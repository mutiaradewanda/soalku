package id.soalku.ai.agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import id.soalku.ai.GeminiProperties;
import org.junit.jupiter.api.Test;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.jupiter.api.Assertions.*;

class AgentGeminiHttpTest {
    @Test void sendsNativeRequestOverHttpWithHeaderKeyAndBoundedResponse() throws Exception {
        var json=new ObjectMapper();
        var payload=new AtomicReference<JsonNode>();var key=new AtomicReference<String>();
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        try {
            server.createContext("/v1beta/models/gemini-3.1-flash-lite:generateContent",exchange->{
                try(exchange) {
                    key.set(exchange.getRequestHeaders().getFirst("x-goog-api-key"));
                    payload.set(json.readTree(exchange.getRequestBody().readNBytes(1024*1024)));
                    byte[] body="""
                            {"candidates":[{"finishReason":"STOP","content":{"role":"model","parts":[{"functionCall":{"name":"read_source","args":{"sourceId":"source-1"}},"thoughtSignature":"opaque"}]}}]}
                            """.getBytes(StandardCharsets.UTF_8);
                    exchange.getResponseHeaders().add("Content-Type","application/json");
                    exchange.sendResponseHeaders(200,body.length);
                    exchange.getResponseBody().write(body);
                }
            });
            server.start();
            var settings=new GeminiProperties("fixture-key","gemini-3.1-flash-lite",URI.create("http://127.0.0.1:"+server.getAddress().getPort()+"/v1beta/"),Duration.ofSeconds(3),1);
            var turn=new AgentGeminiClient(settings).next(List.of(json.readTree("{\"role\":\"user\",\"parts\":[{\"text\":\"source-1\"}]}")),
                    new AgentToolRegistry(new AgentOrchestratorTest.Fixture()).declarations(),Duration.ofSeconds(3));
            assertEquals("fixture-key",key.get());
            assertEquals(6,payload.get().at("/tools/0/functionDeclarations").size());
            assertEquals("AUTO",payload.get().at("/toolConfig/functionCallingConfig/mode").asText());
            assertEquals("read_source",turn.calls().getFirst().name());
            assertEquals("opaque",turn.content().at("/parts/0/thoughtSignature").asText());
        } finally { server.stop(0); }
    }
}
