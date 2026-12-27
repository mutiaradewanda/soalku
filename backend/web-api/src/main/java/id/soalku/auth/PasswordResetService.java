package id.soalku.auth;

import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.*;
import jakarta.annotation.PreDestroy;
import com.fasterxml.jackson.databind.ObjectMapper;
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
    private final ObjectMapper json;
    private final HttpClient client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();
    private final ExecutorService mail=new ThreadPoolExecutor(1,2,30,TimeUnit.SECONDS,new ArrayBlockingQueue<>(30),r->{var t=new Thread(r,"password-reset-mail");t.setDaemon(true);return t;});
    private record Account(long id,long version,String email) {}
    private record Reset(long user,long version) {}
    PasswordResetService(JdbcTemplate jdbc,PasswordEncoder encoder,RequestThrottle throttle,PasswordResetProperties properties,ObjectMapper json){this.jdbc=jdbc;this.encoder=encoder;this.throttle=throttle;this.properties=properties;this.json=json;}
    boolean available(){return properties.available();}
    void request(String email){
        requireEnabled();String identity=email.strip().toLowerCase(Locale.ROOT);
        // Rate-limited, unknown and known accounts deliberately receive the same public response.
        if(!throttle.acquire("password-reset:"+identity,3,900)||!canDeliver(identity))return;
        try{mail.execute(()->issueAndSend(identity));}catch(RejectedExecutionException e){LoggerFactory.getLogger(getClass()).warn("Password reset mail queue full");}
    }
    private void issueAndSend(String identity){
        try{
            var account=jdbc.query("SELECT id,token_version,email FROM pengguna WHERE lower(email)=?",(rs,n)->new Account(rs.getLong(1),rs.getLong(2),rs.getString(3)),identity).stream().findFirst().orElse(null);
            if(account==null)return;
            String value=newToken();
            jdbc.update("INSERT INTO reset_password(token_digest,pengguna_id,token_version,expires_at) VALUES (?,?,?,CURRENT_TIMESTAMP+INTERVAL '15 minutes')",digest(value),account.id(),account.version());
            // Fragment is not sent to the web server or included in ordinary access logs.
            String link="https://soalku26.vercel.app/reset-password#token="+value;
            String body=json.writeValueAsString(Map.of("from",properties.getFrom(),"to",List.of(account.email()),"subject","Reset password SoalKu","text","Jika kamu meminta reset password, buka tautan berikut dalam 15 menit: "+link+"\nJika tidak, abaikan email ini."));
            var req=HttpRequest.newBuilder(URI.create("https://api.resend.com/emails")).timeout(Duration.ofSeconds(12)).header("Authorization","Bearer "+properties.getApiKey()).header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(body)).build();
            int status=client.send(req,HttpResponse.BodyHandlers.discarding()).statusCode();
            if(status<200||status>=300){jdbc.update("DELETE FROM reset_password WHERE token_digest=?",digest(value));LoggerFactory.getLogger(getClass()).warn("Password reset mail rejected; status={}",status);}
        }catch(InterruptedException e){Thread.currentThread().interrupt();}catch(Exception e){LoggerFactory.getLogger(getClass()).warn("Password reset dispatch failed: {}",e.getClass().getSimpleName());}
    }
    @Transactional(timeout=15)
    public void confirm(String token,String password){
        requireEnabled();PasswordChangeService.validate(password,true);
        if(token==null||!token.matches("[A-Za-z0-9_-]{43}"))throw invalid();
        String hashToken=digest(token);
        var reset=jdbc.query("SELECT pengguna_id,token_version FROM reset_password WHERE token_digest=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP",(r,n)->new Reset(r.getLong(1),r.getLong(2)),hashToken).stream().findFirst().orElseThrow(PasswordResetService::invalid);
        String hash=encoder.encode(password);
        // Account lock is taken before locking the reset row. Distinct tokens cannot race to overwrite the password.
        if(jdbc.update("UPDATE pengguna SET password_hash=?,token_version=token_version+1 WHERE id=? AND token_version=?",hash,reset.user(),reset.version())!=1)throw invalid();
        if(jdbc.update("UPDATE reset_password SET used_at=CURRENT_TIMESTAMP WHERE token_digest=? AND used_at IS NULL AND expires_at>CURRENT_TIMESTAMP",hashToken)!=1)throw invalid();
        LoggerFactory.getLogger(getClass()).atInfo().addKeyValue("event","auth.password_reset").addKeyValue("user_id",reset.user()).log("Password reset completed; older sessions revoked");
    }
    @Scheduled(cron="0 17 3 * * *",zone="UTC") void cleanup(){jdbc.update("DELETE FROM reset_password WHERE expires_at<CURRENT_TIMESTAMP-INTERVAL '1 day'");}
    @PreDestroy void shutdown(){mail.shutdownNow();}
    private void requireEnabled(){if(!available())throw new AuthFailure(HttpStatus.SERVICE_UNAVAILABLE,"PASSWORD_RESET_DISABLED","Reset password melalui email belum diaktifkan.");}
    private static AuthFailure invalid(){return new AuthFailure(HttpStatus.BAD_REQUEST,"RESET_INVALID","Tautan reset tidak valid atau sudah kedaluwarsa. Minta tautan baru.");}
    static String newToken(){byte[] bytes=new byte[32];RANDOM.nextBytes(bytes);return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);}
    static String digest(String token){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.US_ASCII)));}catch(java.security.NoSuchAlgorithmException e){throw new IllegalStateException(e);}}
    static boolean canDeliver(String email){String e=email.toLowerCase(Locale.ROOT);return e.contains("@")&&!e.endsWith("@siswa.soalku.id")&&!e.endsWith("@guru.soalku.id")&&!e.endsWith(".test")&&!e.endsWith("@example.com")&&!e.endsWith("@example.org")&&!e.endsWith("@example.net");}
}
