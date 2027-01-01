package id.soalku.ai.agent;

import id.soalku.ai.GeminiProperties;
import id.soalku.extraction.DocumentExtractor;
import id.soalku.material.MaterialStorage;
import java.net.URI;
import java.time.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;
import static id.soalku.ai.agent.AgentRunDtos.*;
import static id.soalku.ai.agent.AgentDtos.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class AgentRunServiceTest {
    private final AgentRunRepository repository=mock(AgentRunRepository.class);
    private final AgentSourceService sources=mock(AgentSourceService.class);
    private final AgentDraftService drafts=mock(AgentDraftService.class);
    private final UUID source=UUID.randomUUID();
    private final Target target=new Target("SMA","Biologi","Sel",2);
    private GeminiProperties config(String key){
        return new GeminiProperties(key,"gemini-3.1-flash-lite",URI.create("https://generativelanguage.googleapis.com/v1beta/"),Duration.ofSeconds(2),2);
    }
    private StartRequest request(Boolean consent){return new StartRequest(source,"SMA","Biologi","Sel",2,consent);}
    @Test void optInAndIdempotencyAreRequiredBeforeQueueing(){
        var service=new AgentRunService(repository,sources,drafts,config("fixture"),true);
        for(Boolean consent:new Boolean[]{null,false}){
            assertEquals("INVALID_RUN",assertThrows(AgentRunException.class,()->service.start(91,"key",request(consent))).code());
        }
        assertThrows(AgentRunException.class,()->service.start(91,null,request(true)));
        assertThrows(AgentRunException.class,()->service.start(91,"bad key",request(true)));
        assertThrows(AgentRunException.class,()->service.start(91,"key",new StartRequest(source,"SMA","Biologi","Sel",11,true)));
        verifyNoInteractions(repository,sources);
    }
    @Test void disabledOrUnconfiguredAgentNeverQueues(){
        assertThrows(AgentRunException.class,()->new AgentRunService(repository,sources,drafts,config("fixture"),false).start(91,"key",request(true)));
        assertThrows(AgentRunException.class,()->new AgentRunService(repository,sources,drafts,config(""),true).start(91,"key",request(true)));
        verifyNoInteractions(repository,sources);
    }
    @Test void controllerUsesJwtSubjectAndReturnsAcceptedNoStore(){
        var service=new AgentRunService(repository,sources,drafts,config("fixture"),true);
        var controller=new AgentRunController(service);
        var run=new RunSummary(UUID.randomUUID(),source,target,"QUEUED","gemini-3.1-flash-lite",0,null,null,Instant.now().plusSeconds(300),Instant.now(),Instant.now());
        when(repository.start(91,source,target,"gemini-3.1-flash-lite","key",false)).thenReturn(run);
        var jwt=Jwt.withTokenValue("fixture").header("alg","none").subject("91").build();
        var response=controller.start(jwt,"key",request(true));
        assertEquals(202,response.getStatusCode().value());
        assertEquals("no-store",response.getHeaders().getCacheControl());
        assertEquals(run,response.getBody());
        verify(repository).start(91,source,target,"gemini-3.1-flash-lite","key",false);
    }
    @Test void cloudFinalizeRejectsMismatchedContentAndNeverMarksReady() throws Exception {
        var storage=mock(MaterialStorage.class);
        var extract=mock(DocumentExtractor.class);
        var service=new AgentSourceService(repository,storage,extract);
        String key="agent/91/"+source+"/original.pdf";
        var row=new AgentRunRepository.SourceRow(new SourceInfo(source,"test.pdf","PDF",3,0,AgentRunRepository.hash(new byte[]{1,2,3}),"UPLOADING",Instant.now()),91,"SUPABASE",key);
        when(repository.reservedSource(91,source)).thenReturn(row);
        when(storage.read("SUPABASE",key,3)).thenReturn(new byte[]{1,2,4});
        assertEquals("SOURCE_CHANGED",assertThrows(AgentRunException.class,()->service.finalizeCloud(91,source)).code());
        verify(repository,never()).readySource(anyLong(),any(),anyInt());
        verifyNoInteractions(extract);
    }
}
