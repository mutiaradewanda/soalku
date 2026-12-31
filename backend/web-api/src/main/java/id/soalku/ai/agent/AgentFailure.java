package id.soalku.ai.agent;

/** Safe, fixed error codes only: never propagate upstream bodies or credentials into traces. */
public final class AgentFailure extends RuntimeException {
    private final String code;
    private final boolean retryable;
    public AgentFailure(String code, boolean retryable) {
        super(code != null && code.matches("[A-Z_]{1,64}") ? code : "AGENT_ERROR");
        this.code = getMessage();
        this.retryable = retryable;
    }
    public String code() { return code; }
    public boolean retryable() { return retryable; }
}
