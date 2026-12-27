package id.soalku.auth;

import java.time.Clock;
import java.util.HashMap;
import java.util.Map;
import org.springframework.stereotype.Component;

/** Bounded, per-instance fixed-window guard; no passwords, tokens or request bodies stored/logged. */
@Component
final class RequestThrottle {
    private static final int CAPACITY=20_000;
    private record Window(long expiresAt,int count){}
    private final Map<String,Window> windows=new HashMap<>();
    private final Clock clock;
    private long cleanupAt;
    RequestThrottle(Clock clock){this.clock=clock;}
    synchronized boolean acquire(String key,int max,int seconds){
        long now=clock.instant().getEpochSecond();
        if(now>=cleanupAt || windows.size()>=CAPACITY){windows.entrySet().removeIf(e->e.getValue().expiresAt()<=now);cleanupAt=now+60;}
        Window existing=windows.get(key);
        if(existing==null || existing.expiresAt()<=now){
            if(existing==null && windows.size()>=CAPACITY)return false;
            windows.put(key,new Window(now+seconds,1));return true;
        }
        if(existing.count()>=max)return false;
        windows.put(key,new Window(existing.expiresAt(),existing.count()+1));return true;
    }
}
