package id.soalku.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties("soalku.password-reset")
public class PasswordResetProperties {
    private boolean enabled=false;
    private String apiKey="",from="";
    public boolean available(){return enabled&&!apiKey.isBlank()&&!from.isBlank();}
    public void setEnabled(boolean value){enabled=value;}
    public boolean isEnabled(){return enabled;}
    public String getApiKey(){return apiKey;}
    public void setApiKey(String value){apiKey=value==null?"":value;}
    public String getFrom(){return from;}
    public void setFrom(String value){from=value==null?"":value;}
}
