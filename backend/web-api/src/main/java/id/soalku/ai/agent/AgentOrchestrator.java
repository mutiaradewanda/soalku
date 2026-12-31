package id.soalku.ai.agent;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.BooleanSupplier;
import static id.soalku.ai.agent.AgentDtos.*;

/** The model chooses tools. The server, not the model, enforces all access and state transitions. */
public final class AgentOrchestrator {
    private static final ObjectMapper JSON=new ObjectMapper();
    private final AgentModel model;
    private final AgentToolRegistry registry;
    private final AgentLimits limits;
    private final Set<Long> active=ConcurrentHashMap.newKeySet();
    public AgentOrchestrator(AgentModel model,AgentToolRegistry registry,AgentLimits limits) {
        this.model=Objects.requireNonNull(model); this.registry=Objects.requireNonNull(registry); this.limits=Objects.requireNonNull(limits);
    }
    public Result run(RunContext context,BooleanSupplier canceled) {
        return run(context,canceled,step->{},limits.timeout());
    }
    public Result run(RunContext context,BooleanSupplier canceled,java.util.function.Consumer<Step> observer,Duration budget) {
        Objects.requireNonNull(observer);Objects.requireNonNull(budget);
        var steps=new ArrayList<Step>();
        if(budget.isNegative()||budget.isZero()) return new Result(State.FAILED,"DEADLINE",steps,null);
        if(!active.add(context.ownerId())) return new Result(State.FAILED,"RUN_ACTIVE",steps,null);
        long deadline=System.nanoTime()+Math.min(limits.timeout().toNanos(),budget.toNanos());
        var session=registry.open(context,limits.maxRevisions());
        var nativeIds=new HashSet<String>();
        int[] retryCount={0};
        try {
            var history=new ArrayList<JsonNode>();
            history.add(JSON.valueToTree(Map.of("role","user","parts",List.of(Map.of("text",JSON.writeValueAsString(
                    Map.of("sourceId",context.sourceId(),"target",context.target())))))));
            while(true) {
                remaining(deadline,canceled);
                if(steps.size()>=limits.maxCalls()) throw fail("TOOL_LIMIT");
                Turn turn=next(history,deadline,canceled,retryCount);
                remaining(deadline,canceled);
                if(turn.calls().isEmpty()) return new Result(State.NEEDS_INPUT,"MODEL_ENDED_WITHOUT_PENDING_DRAFT",steps,null);
                if(turn.calls().size()>limits.maxCalls()-steps.size()) throw fail("TOOL_LIMIT");
                // Reject malformed batches before executing anything. Saving must be the only call in its turn.
                if(turn.calls().size()>1 && turn.calls().stream().anyMatch(c->c.name().equals("save_pending"))) throw fail("INVALID_TOOL_BATCH");
                for(ToolCall call:turn.calls()) {
                    session.check(call);
                    if(call.id()!=null&&!nativeIds.add(call.id())) throw fail("DUPLICATE_CALL_ID");
                }
                history.add(turn.content());
                var responses=JSON.createArrayNode();
                for(ToolCall call:turn.calls()) {
                    Duration remaining=remaining(deadline,canceled);
                    long started=System.nanoTime();
                    int previousSteps=steps.size();
                    try {
                        JsonNode output=session.execute(call,remaining);
                        append(steps,observer,new Step(steps.size()+1,call.name(),"OK",elapsedMillis(started)));
                        if(session.saved()!=null) return new Result(State.WAITING_REVIEW,null,steps,session.saved());
                        remaining(deadline,canceled);
                        var response=JSON.createObjectNode();
                        response.put("name",call.name()); if(call.id()!=null) response.put("id",call.id());
                        response.set("response",output);
                        responses.addObject().set("functionResponse",response);
                    } catch(AgentFailure failure) {
                        if(steps.size()==previousSteps)
                            append(steps,observer,new Step(steps.size()+1,call.name(),failure.code(),elapsedMillis(started)));
                        throw failure;
                    } catch(RuntimeException failure) {
                        if(steps.size()==previousSteps) append(steps,observer,new Step(steps.size()+1,call.name(),"TOOL_ERROR",elapsedMillis(started)));
                        throw fail("TOOL_ERROR");
                    }
                }
                var responseContent=JSON.createObjectNode();
                responseContent.put("role","user"); responseContent.set("parts",responses); history.add(responseContent);
            }
        } catch(AgentFailure failure) {
            return new Result(failure.code().equals("CANCELED")?State.CANCELED:State.FAILED,failure.code(),steps,null);
        } catch(Exception failure) {
            return new Result(State.FAILED,"AGENT_ERROR",steps,null);
        } finally { active.remove(context.ownerId()); }
    }
    private static void append(List<Step> steps,java.util.function.Consumer<Step> observer,Step event) {
        steps.add(event);
        observer.accept(event);
    }
    private Turn next(List<JsonNode> history,long deadline,BooleanSupplier canceled,int[] retryCount) {
        while(true) {
            try { return model.next(history.stream().map(n->(JsonNode)n.deepCopy()).toList(),registry.declarations(),remaining(deadline,canceled)); }
            catch(AgentFailure failure) {
                if(!failure.retryable() || retryCount[0]>=limits.modelRetries()) throw failure;
                Duration wait=limits.backoff().multipliedBy(1L<<retryCount[0]++);
                if(remaining(deadline,canceled).compareTo(wait)<=0) throw fail("DEADLINE");
                try { Thread.sleep(wait); }
                catch(InterruptedException interrupted) { Thread.currentThread().interrupt(); throw fail("CANCELED"); }
            }
        }
    }
    private static Duration remaining(long deadline,BooleanSupplier canceled) {
        if(Thread.currentThread().isInterrupted() || canceled.getAsBoolean()) throw fail("CANCELED");
        long nanos=deadline-System.nanoTime(); if(nanos<=0) throw fail("DEADLINE");
        return Duration.ofNanos(nanos);
    }
    private static long elapsedMillis(long start) { return Duration.ofNanos(System.nanoTime()-start).toMillis(); }
    private static AgentFailure fail(String code) { return new AgentFailure(code,false); }
}
