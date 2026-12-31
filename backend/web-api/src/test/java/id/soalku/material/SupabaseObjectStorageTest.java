package id.soalku.material;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Path;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class SupabaseObjectStorageTest {
    private static final String BASE="https://exampleproject.supabase.co/storage/v1/object/";
    private static final String DIR="materi/7/"+"a".repeat(64);
    @TempDir Path root;

    private static final class StorageFixture implements SupabaseObjectStorage.Exchange {
        final Map<String,byte[]> objects=new HashMap<>();
        final List<String> requests=new ArrayList<>();
        boolean fail;
        boolean publicBucket;
        int bucketLimit=26214400;
        @Override public SupabaseObjectStorage.Reply request(String method,URI uri,Map<String,String> headers,byte[] body,int cap,long deadline) throws IOException {
            assertEquals("sb_secret_fixture",headers.get("apikey"));
            assertFalse(headers.containsKey("Authorization"));
            String url=uri.toString();requests.add(method+" "+url);
            if(fail) throw new IOException("fixture offline");
            if(url.endsWith("/storage/v1/bucket/materi-private"))
                return new SupabaseObjectStorage.Reply(200,("{\"id\":\"materi-private\",\"public\":"+publicBucket+",\"file_size_limit\":"+bucketLimit+"}").getBytes());
            if(url.contains("/object/upload/sign/")||url.contains("/object/sign/")) {
                boolean upload=url.contains("/upload/sign/");
                String relative=uri.getPath().substring("/storage/v1".length())+"?token=fixture";
                return new SupabaseObjectStorage.Reply(200,("{\""+(upload?"url":"signedURL")+"\":\""+relative+"\"}").getBytes());
            }
            if(method.equals("POST")) {
                assertEquals("false",headers.get("x-upsert"));
                assertTrue(url.startsWith(BASE+"materi-private/"));
                if(objects.putIfAbsent(url.substring((BASE+"materi-private/").length()),body.clone())!=null)
                    return new SupabaseObjectStorage.Reply(409,new byte[0]);
                return new SupabaseObjectStorage.Reply(200,new byte[0]);
            }
            assertEquals("GET",method);
            assertTrue(url.startsWith(BASE+"authenticated/materi-private/"));
            byte[] value=objects.get(url.substring((BASE+"authenticated/materi-private/").length()));
            if(value==null) return new SupabaseObjectStorage.Reply(404,new byte[0]);
            if(value.length>cap) throw new MaterialStorage.AssetTooLarge();
            return new SupabaseObjectStorage.Reply(200,value.clone());
        }
    }

    private SupabaseObjectStorage remote(StorageFixture fixture) {
        return new SupabaseObjectStorage(new StorageProperties(root,"SUPABASE","https://exampleproject.supabase.co","materi-private","sb_secret_fixture"),fixture);
    }

    @Test void storesOriginalAndImageWithoutWritingToLocalDiskAndReadsPrivateObject() throws Exception {
        var fixture=new StorageFixture();
        var storage=new MaterialStorage(new StorageProperties(root,"SUPABASE","https://exampleproject.supabase.co","materi-private","sb_secret_fixture"),remote(fixture));
        var staged=storage.stage(Map.of("original.docx",new byte[]{1,2},"images/section-1-image-1.png",new byte[]{3,4}));
        var published=storage.publish(staged,DIR);
        storage.discard(staged);
        assertFalse(java.nio.file.Files.exists(root.resolve(DIR)));
        assertArrayEquals(new byte[]{1,2},fixture.objects.get(DIR+"/original.docx"));
        assertArrayEquals(new byte[]{3,4},storage.read("SUPABASE",DIR+"/images/section-1-image-1.png",2));
        assertThrows(MaterialStorage.AssetTooLarge.class,()->storage.read("SUPABASE",DIR+"/images/section-1-image-1.png",1));
        storage.rollback(published);
        assertTrue(fixture.objects.containsKey(DIR+"/original.docx"),"Remote rollback preserves deterministic recoverable objects");
    }
    @Test void retryNeverOverwritesExistingDifferentBytes() throws Exception {
        var fixture=new StorageFixture();var remote=remote(fixture);
        remote.publish(DIR,Map.of("original.pdf",new byte[]{1}));
        remote.publish(DIR,Map.of("original.pdf",new byte[]{1}));
        assertThrows(MaterialFailure.class,()->remote.publish(DIR,Map.of("original.pdf",new byte[]{9})));
        assertArrayEquals(new byte[]{1},fixture.objects.get(DIR+"/original.pdf"));
    }
    @Test void outageFailsWithoutLocalFallbackAndRejectsTraversal() throws Exception {
        var fixture=new StorageFixture();var remote=remote(fixture);
        var storage=new MaterialStorage(new StorageProperties(root,"SUPABASE","https://exampleproject.supabase.co","materi-private","sb_secret_fixture"),remote);
        fixture.fail=true;
        var staged=storage.stage(Map.of("original.pdf",new byte[]{1}));
        assertThrows(MaterialFailure.class,()->storage.publish(staged,DIR));
        assertFalse(java.nio.file.Files.exists(root.resolve(DIR)));
        int requests=fixture.requests.size();
        assertThrows(IOException.class,()->storage.read("SUPABASE","../private",100));
        assertEquals(requests,fixture.requests.size());
    }
    @Test void publicBucketBlocksWritesAndSignedLinks() {
        var fixture=new StorageFixture();fixture.publicBucket=true;var remote=remote(fixture);
        assertThrows(MaterialFailure.class,()->remote.publish(DIR,Map.of("original.pdf",new byte[]{1})));
        assertThrows(IOException.class,()->remote.sign(DIR+"/original.pdf",true));
        assertTrue(fixture.objects.isEmpty());
        assertTrue(fixture.requests.stream().allMatch(request->request.startsWith("GET ")));
    }
    @Test void signedUrlUsesExactPrivatePathAndToken() throws Exception {
        var remote=remote(new StorageFixture());
        String key="workspace/7/1/12345678-1234-1234-1234-123456789012/original.pdf";
        assertEquals(BASE+"upload/sign/materi-private/"+key+"?token=fixture",remote.sign(key,true));
        assertEquals(BASE+"sign/materi-private/"+key+"?token=fixture",remote.sign(key,false));
    }
    @Test void rejectsInvalidOrUnconfiguredCloudCredentials() {
        assertThrows(IllegalArgumentException.class,()->new StorageProperties(root,"SUPABASE","https://exampleproject.supabase.co","materi-private",""));
        assertThrows(IllegalArgumentException.class,()->new StorageProperties(root,"SUPABASE","https://evil.example","materi-private","sb_secret_fixture"));
        assertThrows(IllegalArgumentException.class,()->new StorageProperties(root,"SUPABASE","https://exampleproject.supabase.co","materi-private","sb_publishable_fixture"));
    }

    @Test void agentSignedUploadRequiresPrivateBoundedBucket() throws Exception {
        var fixture=new StorageFixture();var remote=remote(fixture);
        String path="agent/7/"+UUID.randomUUID()+"/original.pdf";
        assertEquals(BASE+"upload/sign/materi-private/"+path+"?token=fixture",remote.signAgentUpload(path));
        fixture.bucketLimit=26214401;
        assertThrows(IOException.class,()->remote.signAgentUpload(path));
        fixture.bucketLimit=26214400;fixture.publicBucket=true;
        assertThrows(IOException.class,()->remote.signAgentUpload(path));
        assertThrows(IOException.class,()->remote.signAgentUpload(DIR+"/original.pdf"));
    }
    @Test void agentSourceUsesPrivateImmutableTeacherPath() throws Exception {
        var fixture=new StorageFixture();
        var storage=new MaterialStorage(new StorageProperties(root,"SUPABASE","https://exampleproject.supabase.co","materi-private","sb_secret_fixture"),remote(fixture));
        var id=UUID.randomUUID();String path="agent/7/"+id+"/original.pdf";
        storage.publishAgentSource(7,id,"PDF",new byte[]{10,20});
        storage.publishAgentSource(7,id,"PDF",new byte[]{10,20});
        assertArrayEquals(new byte[]{10,20},storage.read("SUPABASE",path,2));
        assertThrows(MaterialFailure.class,()->storage.publishAgentSource(7,id,"PDF",new byte[]{99,20}));
        assertThrows(IllegalArgumentException.class,()->storage.publishAgentSource(7,id,"../PDF",new byte[]{1}));
        assertThrows(IOException.class,()->storage.read("SUPABASE","agent/7/../original.pdf",2));
        assertArrayEquals(new byte[]{10,20},fixture.objects.get(path));
    }
}
