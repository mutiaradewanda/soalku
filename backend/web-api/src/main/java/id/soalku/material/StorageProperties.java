package id.soalku.material;

import java.nio.file.Path;
import java.net.URI;
import java.util.Locale;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

@ConfigurationProperties("soalku.storage")
public record StorageProperties(Path root,String provider,String supabaseUrl,String bucket,String key) {
    public StorageProperties(Path root) { this(root,"LOCAL","","materi-private",""); }
    @ConstructorBinding public StorageProperties {
        if (root == null) throw new IllegalArgumentException("Material storage root is required");
        root=root.toAbsolutePath().normalize();
        provider=provider==null?"LOCAL":provider.trim().toUpperCase(Locale.ROOT);
        if(!provider.equals("LOCAL")&&!provider.equals("SUPABASE")) throw new IllegalArgumentException("Invalid material storage provider");
        if(bucket==null||!bucket.matches("[a-z0-9][a-z0-9-]{1,62}")) throw new IllegalArgumentException("Invalid material storage bucket");
        if(provider.equals("SUPABASE")) {
            // Only the hosted Supabase project is a permitted destination for server credentials.
            if(supabaseUrl==null||!supabaseUrl.matches("https://[a-z0-9]+\\.supabase\\.co/?"))
                throw new IllegalArgumentException("A hosted HTTPS Supabase project URL is required");
            supabaseUrl=supabaseUrl.replaceFirst("/$","");
            if(key==null||!isServerKey(key)) throw new IllegalArgumentException("A server-only Supabase Storage key is required");
        }
    }
    private static boolean isServerKey(String key) {
        if(key.matches("sb_secret_[A-Za-z0-9_-]+")) return true;
        try {
            String[] parts=key.split("\\.",-1);
            return parts.length==3 && new com.fasterxml.jackson.databind.ObjectMapper().readTree(
                    java.util.Base64.getUrlDecoder().decode(parts[1])).path("role").asText().equals("service_role");
        } catch(Exception ignored) { return false; }
    }
    @Override public String toString() { return "StorageProperties[provider="+provider+", bucket="+bucket+"]"; }
}
