package id.soalku.ai.agent;

import org.springframework.http.HttpStatus;

public final class AgentRunException extends RuntimeException {
    private final HttpStatus status;
    private final String code;
    AgentRunException(HttpStatus status,String code,String message) { super(message);this.status=status;this.code=code; }
    public HttpStatus status(){return status;}
    public String code(){return code;}
    static AgentRunException missing(){return new AgentRunException(HttpStatus.NOT_FOUND,"NOT_FOUND","Materi atau proses agen tidak ditemukan.");}
    static AgentRunException conflict(String code,String message){return new AgentRunException(HttpStatus.CONFLICT,code,message);}
    static AgentRunException bad(String code,String message){return new AgentRunException(HttpStatus.BAD_REQUEST,code,message);}
    static AgentRunException limited(){return new AgentRunException(HttpStatus.TOO_MANY_REQUESTS,"AGENT_LIMIT","Batas penggunaan agen tercapai. Coba kembali nanti.");}
    static AgentRunException unavailable(){return new AgentRunException(HttpStatus.SERVICE_UNAVAILABLE,"AGENT_UNAVAILABLE","Assessment Assistant belum tersedia.");}
}
