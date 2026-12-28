package id.soalku.auth;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class RequestThrottleTest {
    @Test void limitIsPerKeyAndResetsAfterWindow() {
        var clock=new AdjustableClock();var limiter=new RequestThrottle(clock);
        assertTrue(limiter.acquire("ai:1",2,60));
        assertTrue(limiter.acquire("ai:1",2,60));
        assertFalse(limiter.acquire("ai:1",2,60));
        assertTrue(limiter.acquire("ai:2",2,60));
        clock.value=clock.value.plusSeconds(60);
        assertTrue(limiter.acquire("ai:1",2,60));
    }
    @Test void protectedAiRequestsAreLimitedPerAuthenticatedAccount() throws Exception {
        var config=new ApiProtectionProperties();config.setAiPerAccountMinute(1);
        var filter=new ApiThrottleFilter(new RequestThrottle(new AdjustableClock()),config,new com.fasterxml.jackson.databind.ObjectMapper());
        var context=org.springframework.security.core.context.SecurityContextHolder.getContext();
        try {
            int step=0;
            for(String owner:new String[]{"42","42","43"}) {
                var jwt=org.springframework.security.oauth2.jwt.Jwt.withTokenValue("fixture").header("alg","HS256").subject(owner).build();
                context.setAuthentication(new org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken(jwt));
                var request=new org.springframework.mock.web.MockHttpServletRequest("POST","/api/ai/extract-materi");
                var response=new org.springframework.mock.web.MockHttpServletResponse();
                filter.doFilter(request,response,new org.springframework.mock.web.MockFilterChain());
                assertEquals(step++==1?429:200,response.getStatus());
                if(response.getStatus()==429)assertEquals("60",response.getHeader("Retry-After"));
            }
            var request=new org.springframework.mock.web.MockHttpServletRequest("POST","/api/ai/extract-materi");
            var response=new org.springframework.mock.web.MockHttpServletResponse();filter.doFilter(request,response,new org.springframework.mock.web.MockFilterChain());
            assertEquals(429,response.getStatus());
        } finally {org.springframework.security.core.context.SecurityContextHolder.clearContext();}
    }
    @Test void avatarMutationsShareAccountBudgetButNotBetweenAccounts() throws Exception {
        var filter=new ApiThrottleFilter(new RequestThrottle(new AdjustableClock()),new ApiProtectionProperties(),new com.fasterxml.jackson.databind.ObjectMapper());
        var context=org.springframework.security.core.context.SecurityContextHolder.getContext();
        try {
            for(int i=0;i<14;i++) {
                String owner=i==13?"second":"first";
                var jwt=org.springframework.security.oauth2.jwt.Jwt.withTokenValue("fixture").header("alg","HS256").subject(owner).build();
                context.setAuthentication(new org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken(jwt));
                var request=new org.springframework.mock.web.MockHttpServletRequest(i%2==0?"PUT":"DELETE","/api/auth/me/avatar");
                var response=new org.springframework.mock.web.MockHttpServletResponse();
                filter.doFilter(request,response,new org.springframework.mock.web.MockFilterChain());
                assertEquals(i==12?429:200,response.getStatus());
            }
        } finally {org.springframework.security.core.context.SecurityContextHolder.clearContext();}
    }
    static class AdjustableClock extends Clock {
        Instant value=Instant.parse("2026-12-27T00:00:00Z");
        public ZoneId getZone(){return ZoneOffset.UTC;}
        public Clock withZone(ZoneId zone){return this;}
        public Instant instant(){return value;}
    }
}
