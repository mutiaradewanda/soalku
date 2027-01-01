package id.soalku.ai.agent;

import id.soalku.ai.GeminiProperties;
import id.soalku.extraction.DocumentExtractor;
import jakarta.annotation.PreDestroy;
import java.time.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.slf4j.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthIndicator;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** Separate worker thread: existing CBT expiry and Storage cleanup scheduler never waits for Gemini. */
@Component
class AgentWorker implements HealthIndicator {
    private static final Logger log=LoggerFactory.getLogger(AgentWorker.class);
    private final AgentRunRepository repository;
    private final AgentSourceService sources;
    private final DocumentExtractor extractor;
    private final GeminiProperties gemini;
    private final boolean enabled;
    private AgentGeminiClient client; // accessed only by the worker thread
    private final AtomicBoolean busy=new AtomicBoolean();
    private final AtomicBoolean stopping=new AtomicBoolean();
    private final ExecutorService executor=Executors.newSingleThreadExecutor(r->{var t=new Thread(r,"soalku-assessment-agent");t.setDaemon(true);return t;});
    AgentWorker(AgentRunRepository repository,AgentSourceService sources,DocumentExtractor extractor,GeminiProperties gemini,
                @Value("${soalku.agent.enabled:false}")boolean enabled){
        this.repository=repository;this.sources=sources;this.extractor=extractor;this.gemini=gemini;this.enabled=enabled;
    }
    @Scheduled(initialDelayString="${soalku.agent.poll-ms:5000}",fixedDelayString="${soalku.agent.poll-ms:5000}")
    public void poll(){
        if(executor.isShutdown()||!busy.compareAndSet(false,true))return;
        try{
            executor.execute(()->{
                try{
                    repository.reapExpired();
                    sources.cleanOne();
                    if(enabled&&gemini.configured()) repository.claim(gemini.model()).ifPresent(claim->{
                        if(client==null)client=new AgentGeminiClient(gemini);
                        process(claim,client);
                    });
                }
                catch(RuntimeException ex){log.atWarn().addKeyValue("event","agent.worker_error").addKeyValue("type",ex.getClass().getSimpleName()).log("Agent poll interrupted or unavailable; lease protects recovery");}
                finally{busy.set(false);}
            });
        }catch(RejectedExecutionException ex){busy.set(false);}
    }
    void process(AgentRunRepository.Claim claim,AgentGeminiClient client){
        long started=System.nanoTime();
        var ports=new AgentDocumentTools(extractor,sources,client,(context,draft,evidence,remaining)->repository.savePending(claim,draft,evidence));
        var orchestrator=new AgentOrchestrator(client,new AgentToolRegistry(ports),AgentLimits.defaults());
        // Deadline persisted in DB; local duration is never allowed to extend it.
        var budget=Duration.between(Instant.now(),claim.run().deadline());
        var result=orchestrator.run(claim.context(),()->!repository.heartbeat(claim),step->repository.recordStep(claim,step),budget,kind->repository.consume(claim,kind));
        if(!stopping.get()&&!Thread.currentThread().isInterrupted())repository.finish(claim,result.state(),result.code());
        log.atInfo().addKeyValue("event","agent.run_attempt_finished").addKeyValue("run_id",claim.run().id())
                .addKeyValue("attempt",claim.attempt()).addKeyValue("outcome",result.state()).addKeyValue("code",result.code())
                .addKeyValue("duration_ms",Duration.ofNanos(System.nanoTime()-started).toMillis()).log("Agent attempt completed");
    }
    @PreDestroy public void stop(){stopping.set(true);executor.shutdownNow();}
    @Override public Health health(){
        if(!enabled)return Health.up().withDetail("enabled",false).build();
        return gemini.configured()&&!executor.isShutdown()?Health.up().withDetail("enabled",true).build():Health.down().withDetail("enabled",true).build();
    }
}
