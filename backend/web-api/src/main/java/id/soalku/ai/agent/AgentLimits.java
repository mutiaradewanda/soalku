package id.soalku.ai.agent;

import java.time.Duration;
import java.util.Objects;

public record AgentLimits(int maxCalls, int maxRevisions, Duration timeout, int modelRetries, Duration backoff) {
    public AgentLimits {
        Objects.requireNonNull(timeout); Objects.requireNonNull(backoff);
        if (maxCalls < 1 || maxCalls > 12 || maxRevisions < 0 || maxRevisions > 2 ||
                timeout.isZero() || timeout.isNegative() || timeout.compareTo(Duration.ofMinutes(5)) > 0 ||
                modelRetries < 0 || modelRetries > 2 || backoff.isNegative() || backoff.compareTo(Duration.ofSeconds(2)) > 0)
            throw new IllegalArgumentException("Invalid agent limits");
    }
    public static AgentLimits defaults() { return new AgentLimits(12,2,Duration.ofMinutes(5),2,Duration.ofMillis(250)); }
}
