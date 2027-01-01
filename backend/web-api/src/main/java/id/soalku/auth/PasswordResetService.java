package id.soalku.auth;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.concurrent.*;
import jakarta.annotation.PreDestroy;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class PasswordResetService {
    private static final SecureRandom RANDOM=new SecureRandom();
    private final JdbcTemplate jdbc;
    private final PasswordEncoder encoder;
    private final RequestThrottle throttle;
    private final PasswordResetProperties properties;
    private final ResendPasswordResetMailer sender;
    private final ExecutorService mail=new ThreadPoolExecutor(1,2,30,TimeUnit.SECONDS,new ArrayBlockingQueue<>(30),r->{var t=new Thread(r,"password-reset-mail");t.setDaemon(true);return t;});
    private record Account(long id,long version,String email) {}
    private record Reset(long user,long version) {}
    PasswordResetService(JdbcTemplate jdbc,PasswordEncoder encoder,RequestThrottle throttle,PasswordResetProperties properties,ResendPasswordResetMailer sender){this.jdbc=jdbc;this.encoder=encoder;this.throttle=throttle;this.properties=properties;this.sender=sender;}
    boolean available(){return properties.available();}
    void request(String email){
        requireEnabled();String identity=email.strip().toLowerCase(Locale.ROOT);
        // Rate-limited, unknown and known accounts deliberately receive the same public response.
        if(!throttle.acquire("password-reset:"+identity,3,900)||!canDeliver(identity))return;
        try{mail.execute(()->issueAndSend(identity));}catch(RejectedExecutionException e){LoggerFactory.getLogger(getClass()).warn("Password reset mail queue full");}
    }
    private void issueAndSend(String identity){
        String pendingDigest=null;
        try{
            var account=jdbc.query("SELECT id,token_version,email FROM pengguna WHERE lower(email)=? AND email_verified_at IS NOT NULL AND verified_email=lower(email)",(rs,n)->new Account(rs.getLong(1),rs.getLong(2),rs.getString(3)),identity).stream().findFirst().orElse(null);
            if(account==null||!canDeliver(account.email()))return;
            String value=newToken();
            pendingDigest=digest(value);
            jdbc.update("INSERT INTO reset_password(token_digest,pengguna_id,token_version,expires_at) VALUES (?,?,?,CURRENT_TIMESTAMP+INTERVAL '15 minutes')",pendingDigest,account.id(),account.version());
            // Fragment is not sent to the web server or included in ordinary access logs.
            String link="https://soalku26.vercel.app/reset-password#token="+value;
            int status=sender.send(account.email(),link);
            if(status>=200&&status<300)pendingDigest=null;
            else LoggerFactory.getLogger(getClass()).warn("Password reset mail rejected; status={}",status);
        }catch(InterruptedException e){Thread.currentThread().interrupt();}catch(Exception e){LoggerFactory.getLogger(getClass()).warn("Password reset dispatch failed: {}",e.getClass().getSimpleName());}
        finally{
            // Failed, timed-out or interrupted mail must not leave a usable recovery credential.
            if(pendingDigest!=null)try{jdbc.update("DELETE FROM reset_password WHERE token_digest=? AND used_at IS NULL",pendingDigest);}
            catch(org.springframework.dao.DataAccessException e){LoggerFactory.getLogger(getClass()).warn("Password reset cleanup failed: {}",e.getClass().getSimpleName());}
        }
    }
    boolean verified(long owner) {
        return Boolean.TRUE.equals(jdbc.queryForObject("SELECT email_verified_at IS NOT NULL AND verified_email=lower(email) FROM pengguna WHERE id=?",Boolean.class,owner));
    }
    void requestVerification(long owner,long version){
        requireEnabled();
        if(!throttle.acquire("email-verify:"+owner,3,900))return;
        try{mail.execute(()->issueVerification(owner,version));}
        catch(RejectedExecutionException ex){LoggerFactory.getLogger(getClass()).warn("Verification mail queue full");}
    }
    private void issueVerification(long owner,long version){
        String pending=null;
        try{
            var account=jdbc.query("SELECT id,token_version,email FROM pengguna WHERE id=? AND token_version=? AND (email_verified_at IS NULL OR verified_email<>lower(email))",
                    (rs,n)->new Account(rs.getLong(1),rs.getLong(2),rs.getString(3)),owner,version).stream().findFirst().orElse(null);
            if(account==null||!canDeliver(account.email())||!throttle.acquire("email-verify-address:"+account.email().toLowerCase(Locale.ROOT),3,900)||!throttle.acquire("email-verify-global",30,900))return;
            String token=newToken();pending=digest(token);
            jdbc.update("INSERT INTO email_verification(token_digest,pengguna_id,token_version,email,expires_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP+INTERVAL '15 minutes')",
                    pending,owner,version,account.email().toLowerCase(Locale.ROOT));
            int status=sender.sendVerification(account.email(),token);
            if(status>=200&&status<300)pending=null;
        }catch(InterruptedException ex){Thread.currentThread().interrupt();}
        catch(Exception ex){LoggerFactory.getLogger(getClass()).warn("Verification mail failed: {}",ex.getClass().getSimpleName());}
        finally{if(pending!=null)try{jdbc.update("DELETE FROM email_verification WHERE token_digest=? AND used_at IS NULL",pending);}
        catch(org.springframework.dao.DataAccessException ex){LoggerFactory.getLogger(getClass()).warn("Verification token cleanup failed");}}
    }
    @Transactional(timeout=15)
    public void confirmVerification(long owner,long version,String token){
        requireEnabled();
        if(token==null||!token.matches("[A-Za-z0-9_-]{43}"))throw invalidVerification();
        String digest=digest(token);
        // Lock the account before consuming token; ensure same owner, email and credential version.
        if(jdbc.update("""
            UPDATE pengguna p SET email_verified_at=CURRENT_TIMESTAMP,verified_email=lower(p.email)
            WHERE p.id=? AND p.token_version=? AND EXISTS(
                SELECT 1 FROM email_verification v WHERE v.token_digest=? AND v.pengguna_id=p.id
                AND v.token_version=p.token_version AND v.email=lower(p.email)
                AND v.used_at IS NULL AND v.expires_at>CURRENT_TIMESTAMP)
            """,owner,version,digest)!=1)throw invalidVerification();
        if(jdbc.update("UPDATE email_verification SET used_at=CURRENT_TIMESTAMP WHERE token_digest=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP",digest)!=1)
            throw invalidVerification();
    }
    private static AuthFailure invalidVerification(){return new AuthFailure(HttpStatus.BAD_REQUEST,"VERIFICATION_INVALID","Kode verifikasi tidak valid atau sudah kedaluwarsa.");}
    @Transactional(timeout=15)
    public void confirm(String token,String password){
        requireEnabled();PasswordChangeService.validate(password,true);
        if(token==null||!token.matches("[A-Za-z0-9_-]{43}"))throw invalid();
        String hashToken=digest(token);
        var reset=jdbc.query("SELECT pengguna_id,token_version FROM reset_password WHERE token_digest=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP",(r,n)->new Reset(r.getLong(1),r.getLong(2)),hashToken).stream().findFirst().orElseThrow(PasswordResetService::invalid);
        String hash=encoder.encode(password);
        // Account lock is taken before locking the reset row. Distinct tokens cannot race to overwrite the password.
        if(jdbc.update("UPDATE pengguna SET password_hash=?,token_version=token_version+1 WHERE id=? AND token_version=? AND email_verified_at IS NOT NULL AND verified_email=lower(email)",hash,reset.user(),reset.version())!=1)throw invalid();
        if(jdbc.update("UPDATE reset_password SET used_at=CURRENT_TIMESTAMP WHERE token_digest=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP",hashToken)!=1)throw invalid();
        LoggerFactory.getLogger(getClass()).atInfo().addKeyValue("event","auth.password_reset").addKeyValue("user_id",reset.user()).log("Password reset completed; older sessions revoked");
    }
    @Scheduled(cron="0 17 3 * * *",zone="UTC") void cleanup(){jdbc.update("DELETE FROM reset_password WHERE expires_at<CURRENT_TIMESTAMP-INTERVAL '1 day'");jdbc.update("DELETE FROM email_verification WHERE expires_at<CURRENT_TIMESTAMP-INTERVAL '1 day'");}
    @PreDestroy void shutdown(){mail.shutdownNow();}
    private void requireEnabled(){if(!available())throw new AuthFailure(HttpStatus.SERVICE_UNAVAILABLE,"PASSWORD_RESET_DISABLED","Reset password melalui email belum diaktifkan.");}
    private static AuthFailure invalid(){return new AuthFailure(HttpStatus.BAD_REQUEST,"RESET_INVALID","Tautan reset tidak valid atau sudah kedaluwarsa. Minta tautan baru.");}
    static String newToken(){byte[] bytes=new byte[32];RANDOM.nextBytes(bytes);return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);}
    static String digest(String token){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII)));}catch(java.security.NoSuchAlgorithmException e){throw new IllegalStateException(e);}}
    static boolean canDeliver(String email){String e=email.toLowerCase(Locale.ROOT);return e.contains("@")&&!e.endsWith("@siswa.soalku.id")&&!e.endsWith("@guru.soalku.id")&&!e.endsWith(".test")&&!e.endsWith(".invalid")&&!e.endsWith(".localhost")&&!e.endsWith("@example.com")&&!e.endsWith("@example.org")&&!e.endsWith("@example.net");}
}
