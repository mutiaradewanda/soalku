package id.soalku.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Component;

/** Sends transactional mail only; provider credentials never leave the backend. */
@Component
class ResendPasswordResetMailer {
    private final PasswordResetProperties properties;
    private final ObjectMapper json;
    private final HttpClient client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();
    ResendPasswordResetMailer(PasswordResetProperties properties,ObjectMapper json){this.properties=properties;this.json=json;}
    int send(String email,String link) throws IOException,InterruptedException {
        return sendPayload(payload(properties.getFrom(),email,link));
    }
    int sendVerification(String email,String token)throws IOException,InterruptedException{
        return sendPayload(Map.of("from",properties.getFrom(),"to",List.of(email),"subject","Verifikasi email SoalKu",
                "text","Salin kode ini ke Profil akun SoalKu dalam 15 menit: "+token+"\nJangan bagikan kode kepada siapa pun. Jika tidak meminta, abaikan email ini."));
    }
    private int sendPayload(Map<String,Object> data)throws IOException,InterruptedException{
        var req=HttpRequest.newBuilder(URI.create("https://api.resend.com/emails"))
                .timeout(Duration.ofSeconds(12)).header("Authorization","Bearer "+properties.getApiKey())
                .header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(data))).build();
        return client.send(req,HttpResponse.BodyHandlers.discarding()).statusCode();
    }
    static Map<String,Object> payload(String sender,String email,String link){
        return Map.of("from",sender,"to",List.of(email),"subject","Reset password SoalKu","text","Jika kamu meminta reset password, buka tautan berikut dalam 15 menit: "+link+"\nJika tidak, abaikan email ini.");
    }
}
