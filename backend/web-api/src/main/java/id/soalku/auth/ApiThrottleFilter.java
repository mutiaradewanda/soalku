package id.soalku.auth;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;

final class ApiThrottleFilter extends OncePerRequestFilter {
    private final RequestThrottle limits;
    private final ApiProtectionProperties config;
    private final ObjectMapper json;
    ApiThrottleFilter(RequestThrottle limits,ApiProtectionProperties config,ObjectMapper json){this.limits=limits;this.config=config;this.json=json;}
    @Override protected void doFilterInternal(HttpServletRequest req,HttpServletResponse res,FilterChain chain)throws ServletException,IOException {
        String method=req.getMethod();
        String path=req.getRequestURI().substring(req.getContextPath().length()); String key=null;int max=0;
        boolean avatarMutation="/api/auth/me/avatar".equals(path)&&("PUT".equals(method)||"DELETE".equals(method));
        boolean moduleMutation="PUT".equals(method)&&path.matches("/api/siswa/modul/[^/]+");
        if(!"POST".equals(method)&&!avatarMutation&&!moduleMutation){chain.doFilter(req,res);return;}
        // Do not trust arbitrary client-supplied X-Forwarded-For. Proxy clients share an address budget.
        if(avatarMutation) {
            if(SecurityContextHolder.getContext().getAuthentication() instanceof JwtAuthenticationToken auth){key="avatar:"+auth.getName();max=12;}
        }
        else if(moduleMutation){
            if(SecurityContextHolder.getContext().getAuthentication() instanceof JwtAuthenticationToken auth){key="module-save:"+auth.getName();max=20;}
        }
        else if("/api/auth/login".equals(path)){key="login-address:"+req.getRemoteAddr();max=config.getLoginPerAddressMinute();}
        else if("/api/auth/refresh".equals(path)){key="refresh-address:"+req.getRemoteAddr();max=600;}
        else if((path.startsWith("/api/auth/password-reset/")||path.startsWith("/api/auth/email-verification"))){key="reset-address:"+req.getRemoteAddr();max=20;}
        else if("/api/auth/register".equals(path)){key="register-address:"+req.getRemoteAddr();max=config.getRegisterPerAddressMinute();}
        else if(path.matches("/api/siswa/modul/[^/]+/source/upload-url")) {
            if(SecurityContextHolder.getContext().getAuthentication() instanceof JwtAuthenticationToken auth){key="source-upload:"+auth.getName();max=10;}
        }
        else if(path.startsWith("/api/mentor/agent/")) {
            if(SecurityContextHolder.getContext().getAuthentication() instanceof JwtAuthenticationToken auth){key="agent:"+auth.getName();max=12;}
        }
        else if(path.equals("/api/ai/extract-materi")||path.equals("/api/mentor/soal/generate")||path.equals("/api/mentor/soal/ocr")||path.equals("/api/mentor/soal/revise")||path.matches("/api/materi/[^/]+/generate")) {
            if(SecurityContextHolder.getContext().getAuthentication() instanceof JwtAuthenticationToken auth){key="ai:"+auth.getName();max=config.getAiPerAccountMinute();}
        }
        if(key!=null&&!limits.acquire(key,max,60)){
            res.setStatus(429);res.setHeader("Retry-After","60");res.setHeader("Cache-Control","no-store");res.setContentType("application/json");
            json.writeValue(res.getOutputStream(),new ApiErrors.ErrorBody("RATE_LIMITED","Terlalu banyak permintaan. Coba lagi dalam satu menit."));return;
        }
        chain.doFilter(req,res);
    }
}
