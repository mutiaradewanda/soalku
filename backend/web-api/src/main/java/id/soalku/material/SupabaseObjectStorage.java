package id.soalku.material;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.Flow;

/** Private Storage REST API. Credentials stay server-side; no public object URLs or upserts. */
final class SupabaseObjectStorage {
    private static final int MAX_ASSET=25*1024*1024;
    private static final int MAX_RESPONSE=64*1024;
    private static final long REQUEST_NANOS=Duration.ofSeconds(12).toNanos();
    private final StorageProperties config;
    private final Exchange exchange;
    record Reply(int status,byte[] body) { }
    interface Exchange {
        Reply request(String method,URI uri,Map<String,String> headers,byte[] body,int cap,long deadline) throws IOException;
    }
    SupabaseObjectStorage(StorageProperties config) { this(config,http()); }
    SupabaseObjectStorage(StorageProperties config,Exchange exchange) { this.config=config;this.exchange=exchange; }

    void publish(String directory,Map<String,byte[]> files) {
        long deadline=System.nanoTime()+Duration.ofSeconds(45).toNanos();
        if(!healthy()) throw new MaterialFailure(503,"STORAGE_UNAVAILABLE","Bucket penyimpanan privat tidak tersedia.");
        for(var file:files.entrySet()) {
            String path=directory+"/"+file.getKey();
            try {
                validate(path);
                byte[] bytes=file.getValue();
                if(bytes.length==0||bytes.length>MAX_ASSET) throw new MaterialStorage.AssetTooLarge();
                Reply reply=request("POST","object/"+config.bucket()+"/"+path,bytes,mime(path),MAX_RESPONSE,deadline);
                if(reply.status()>=200&&reply.status()<300) continue;
                if(reply.status()==409||reply.status()==400) {
                    // Supabase returns either 409 or legacy 400 for an existing object.
                    // Confirm bytes, rather than trusting the error body or replacing the object.
                    byte[] existing=read(path,MAX_ASSET,deadline);
                    if(Arrays.equals(existing,bytes)) continue;
                    throw new MaterialFailure(409,"STORAGE_CONFLICT","Berkas penyimpanan bertentangan; hubungi pengelola.");
                }
                throw new IOException("Storage upload rejected: HTTP "+reply.status());
            } catch(IOException failure) {
                // The remote write may have succeeded even if its response was lost.
                // Preserve immutable deterministic objects for a safe retry; never delete another transaction's files.
                throw new MaterialFailure(503,"STORAGE_UNAVAILABLE","Penyimpanan materi tidak tersedia. Silakan coba kembali.",failure);
            }
        }
    }
    byte[] read(String path,int cap) throws IOException {
        return read(path,cap,System.nanoTime()+REQUEST_NANOS);
    }
    private byte[] read(String path,int cap,long deadline) throws IOException {
        validate(path);
        Reply reply=request("GET","object/authenticated/"+config.bucket()+"/"+path,null,null,cap,deadline);
        if(reply.status()!=200) throw new IOException("Private Storage read failed: HTTP "+reply.status());
        if(reply.body().length>cap) throw new MaterialStorage.AssetTooLarge();
        return reply.body();
    }
    boolean healthy() {
        try {
            var reply=request("GET","bucket/"+config.bucket(),null,null,MAX_RESPONSE,System.nanoTime()+REQUEST_NANOS);
            if(reply.status()!=200) return false;
            var json=new ObjectMapper().readTree(reply.body());
            return json.path("id").asText().equals(config.bucket()) && json.path("public").isBoolean() && !json.path("public").asBoolean();
        } catch(IOException|RuntimeException failure) { return false; }
    }
    String signAgentUpload(String path) throws IOException {
        validate(path);
        if(!path.startsWith("agent/"))throw new IOException("Not an agent source");
        var reply=request("GET","bucket/"+config.bucket(),null,null,MAX_RESPONSE,System.nanoTime()+REQUEST_NANOS);
        if(reply.status()!=200)throw new IOException("Private bucket unavailable");
        var bucket=new ObjectMapper().readTree(reply.body());
        var limit=bucket.path("file_size_limit");
        if(!config.bucket().equals(bucket.path("id").asText())||!bucket.path("public").isBoolean()||bucket.path("public").asBoolean()
                ||!limit.isIntegralNumber()||!limit.canConvertToLong()||limit.asLong()<1||limit.asLong()>MAX_ASSET)
            throw new IOException("Agent signed upload requires a private bucket with at most 25 MB file limit");
        return sign(path,true);
    }
    String sign(String path,boolean upload) throws IOException {
        validate(path);
        if(!healthy()) throw new IOException("Private bucket unavailable");
        String endpoint="object/"+(upload?"upload/sign/":"sign/")+config.bucket()+"/"+path;
        byte[] body=(upload?"{}":"{\"expiresIn\":60}").getBytes(java.nio.charset.StandardCharsets.UTF_8);
        var reply=request("POST",endpoint,body,"application/json",MAX_RESPONSE,System.nanoTime()+REQUEST_NANOS);
        if(reply.status()<200||reply.status()>=300) throw new IOException("Storage signing failed: HTTP "+reply.status());
        var tree=new ObjectMapper().readTree(reply.body());
        String value=tree.path(upload?"url":"signedURL").asText();
        if(value.startsWith("/object/")) value="/storage/v1"+value;
        if(!value.startsWith("/storage/v1/"+endpoint+"?")) throw new IOException("Invalid Storage signed URL");
        final URI uri;
        try { uri=URI.create(config.supabaseUrl()+value); }
        catch(IllegalArgumentException failure) { throw new IOException("Invalid Storage signed URL"); }
        if(!uri.getPath().equals("/storage/v1/"+endpoint)||uri.getRawQuery()==null||!uri.getRawQuery().startsWith("token=")||uri.getRawFragment()!=null)
            throw new IOException("Invalid Storage signed URL");
        return uri.toString();
    }
    void delete(String path) throws IOException {
        validate(path);
        byte[] body=new ObjectMapper().writeValueAsBytes(Map.of("prefixes",List.of(path)));
        Reply reply=request("DELETE","object/"+config.bucket(),body,"application/json",MAX_RESPONSE,System.nanoTime()+REQUEST_NANOS);
        if(reply.status()!=404&&(reply.status()<200||reply.status()>=300)) throw new IOException("Storage deletion failed: HTTP "+reply.status());
    }
    private Reply request(String method,String endpoint,byte[] body,String mime,int cap,long deadline) throws IOException {
        if(System.nanoTime()>=deadline) throw new IOException("Storage deadline exceeded");
        var headers=new HashMap<String,String>();
        headers.put("apikey",config.key());
        // Legacy service_role JWT needs Bearer; the newer sb_secret key is NOT a JWT.
        if(!config.key().startsWith("sb_secret_")) headers.put("Authorization","Bearer "+config.key());
        if(body!=null) {
            headers.put("Content-Type",mime);headers.put("x-upsert","false");headers.put("Cache-Control","no-store");
        }
        return exchange.request(method,URI.create(config.supabaseUrl()+"/storage/v1/"+endpoint),Map.copyOf(headers),body,cap,deadline);
    }
    static void validate(String path) throws IOException {
        if(path==null||!path.matches("(materi/[1-9][0-9]*/[a-f0-9]{64}/(original\\.(pdf|docx)|images/section-[1-9][0-9]*-image-[1-9][0-9]*\\.png)|workspace/[1-9][0-9]*/[1-9][0-9]*/[a-f0-9-]{36}/original\\.(pdf|docx)|agent/[1-9][0-9]*/[a-f0-9-]{36}/original\\.(pdf|docx))"))
            throw new IOException("Invalid private material object path");
    }
    static String mime(String path) {
        if(path.endsWith(".pdf")) return "application/pdf";
        if(path.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
        return "image/png";
    }
    private static Exchange http() {
        // Creating an HttpClient may open sockets; only configured cloud mode constructs it.
        var client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();
        return (method,uri,headers,body,cap,deadline) -> {
            long nanos=Math.min(REQUEST_NANOS,deadline-System.nanoTime());
            if(nanos<=0) throw new IOException("Storage deadline exceeded");
            var builder=HttpRequest.newBuilder(uri).timeout(Duration.ofNanos(nanos))
                    .method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofByteArray(body));
            headers.forEach(builder::header);
            var future=client.sendAsync(builder.build(),info->new BoundedBody(info.statusCode()==200&&method.equals("GET")?cap:MAX_RESPONSE));
            try {
                var response=future.get(nanos,TimeUnit.NANOSECONDS);
                return new Reply(response.statusCode(),response.body());
            } catch(ExecutionException failure) {
                for(Throwable cause=failure.getCause();cause!=null;cause=cause.getCause())
                    if(cause instanceof MaterialStorage.AssetTooLarge limit) throw limit;
                if(failure.getCause() instanceof IOException io) throw io;
                throw new IOException("Storage request failed",failure.getCause());
            } catch(TimeoutException failure) {
                future.cancel(true);throw new IOException("Storage request timed out",failure);
            } catch(InterruptedException failure) {
                future.cancel(true);Thread.currentThread().interrupt();throw new IOException("Storage request interrupted",failure);
            }
        };
    }
    /** Enforces the response cap even for chunked bodies with no Content-Length. */
    private static final class BoundedBody implements HttpResponse.BodySubscriber<byte[]> {
        private final int cap;
        private final ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        private final CompletableFuture<byte[]> result=new CompletableFuture<>();
        private Flow.Subscription subscription;
        BoundedBody(int cap) { this.cap=cap; }
        public CompletionStage<byte[]> getBody() { return result; }
        public void onSubscribe(Flow.Subscription subscription) { this.subscription=subscription;subscription.request(1); }
        public void onNext(List<ByteBuffer> buffers) {
            for(var buffer:buffers) {
                if(buffer.remaining()>cap-bytes.size()) {
                    subscription.cancel();result.completeExceptionally(new MaterialStorage.AssetTooLarge());return;
                }
                byte[] chunk=new byte[buffer.remaining()];buffer.get(chunk);bytes.writeBytes(chunk);
            }
            subscription.request(1);
        }
        public void onError(Throwable failure) { result.completeExceptionally(failure); }
        public void onComplete() { result.complete(bytes.toByteArray()); }
    }
}
