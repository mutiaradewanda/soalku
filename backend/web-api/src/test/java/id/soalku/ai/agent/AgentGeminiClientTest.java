package id.soalku.ai.agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import id.soalku.ai.GeminiProperties;
import org.junit.jupiter.api.Test;
import java.net.URI;
import java.time.Duration;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static id.soalku.ai.agent.AgentDtos.*;

class AgentGeminiClientTest {
    private static final ObjectMapper JSON=new ObjectMapper();
    private static GeminiProperties config() { return new GeminiProperties("test-key","gemini-3.1-flash-lite",URI.create("https://generativelanguage.googleapis.com/v1beta/"),Duration.ofSeconds(2),1); }
    private static byte[] bytes(String value) { return value.getBytes(java.nio.charset.StandardCharsets.UTF_8); }
    @Test void emitsNativeToolsAndKeepsOpaqueModelPartsAndFunctionResponseId() throws Exception {
        var requests=new ArrayList<JsonNode>();
        var responses=new ArrayDeque<String>(List.of(
                """
                {"candidates":[{"finishReason":"STOP","content":{"role":"model","parts":[{"thought":true,"text":"internal"},{"functionCall":{"id":"native-123","name":"read_source","args":{"sourceId":"source-1"}},"thoughtSignature":"signed-opaque"}]}}]}
                """,
                """
                {"candidates":[{"finishReason":"STOP","content":{"role":"model","parts":[{"text":"Need more input."}]}}]}
                """));
        var c=new AgentGeminiClient(config(),(uri,key,body,timeout)->{
            assertEquals("/v1beta/models/gemini-3.1-flash-lite:generateContent",uri.getPath());
            assertEquals("test-key",key); assertTrue(timeout.compareTo(Duration.ofSeconds(1))<=0);
            try { requests.add(JSON.readTree(body)); } catch(Exception e) { throw new AssertionError(e); }
            return new AgentGeminiClient.Reply(200,bytes(responses.remove()));
        });
        var declarations=new AgentToolRegistry(new AgentOrchestratorTest.Fixture()).declarations();
        var user=JSON.readTree("""
                {"role":"user","parts":[{"text":"source-1"}]}
                """);
        var first=c.next(List.of(user),declarations,Duration.ofSeconds(1));
        assertEquals("native-123",first.calls().getFirst().id());
        assertEquals("read_source",first.calls().getFirst().name());
        assertEquals("source-1",first.calls().getFirst().args().path("sourceId").asText());
        var functionResult=JSON.readTree("""
                {"role":"user","parts":[{"functionResponse":{"id":"native-123","name":"read_source","response":{"format":"PDF"}}}]}
                """);
        assertTrue(c.next(List.of(user,first.content(),functionResult),declarations,Duration.ofSeconds(1)).calls().isEmpty());
        assertEquals(6,requests.getFirst().at("/tools/0/functionDeclarations").size());
        assertEquals("AUTO",requests.getFirst().at("/toolConfig/functionCallingConfig/mode").asText());
        assertFalse(requests.getFirst().path("generationConfig").has("responseMimeType"));
        assertEquals("signed-opaque",requests.get(1).at("/contents/1/parts/1/thoughtSignature").asText());
        assertEquals("native-123",requests.get(1).at("/contents/2/parts/0/functionResponse/id").asText());
        assertFalse(first.toString().contains("internal"));
    }
    @Test void rejectsMalformedAndTruncatedProviderOutput() {
        for(String body:List.of(
                "{\"candidates\":[]}",
                "{\"candidates\":[{\"finishReason\":\"MAX_TOKENS\",\"content\":{\"parts\":[{\"text\":\"partial\"}]}}]}",
                "{\"candidates\":[{\"finishReason\":\"STOP\",\"content\":{\"parts\":[{\"functionCall\":{\"name\":\"read_source\",\"args\":[]}}]}}]}",
                "{\"candidates\":[{\"finishReason\":\"STOP\",\"content\":{\"parts\":[{\"functionCall\":{\"name\":\"read_source\",\"name\":\"save_pending\",\"args\":{}}}]}}]}")) {
            var c=new AgentGeminiClient(config(),(u,k,b,t)->new AgentGeminiClient.Reply(200,bytes(body)));
            var err=assertThrows(AgentFailure.class,()->c.next(List.of(),List.of(),Duration.ofSeconds(1)));
            assertFalse(err.retryable());
        }
    }
    @Test void classifiesTransientHttpStatusWithoutLeakingBodyOrKey() {
        for(int status:List.of(400,401,403,408,429,500,503)) {
            var c=new AgentGeminiClient(config(),(u,k,b,t)->new AgentGeminiClient.Reply(status,bytes("secret prompt/API key")));
            var err=assertThrows(AgentFailure.class,()->c.next(List.of(),List.of(),Duration.ofSeconds(1)));
            assertEquals(status==408||status==429||status>=500,err.retryable());
            assertFalse(err.getMessage().contains("secret"));
        }
    }
}
