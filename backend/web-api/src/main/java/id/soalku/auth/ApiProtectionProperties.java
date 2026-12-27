package id.soalku.auth;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.validation.annotation.Validated;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotEmpty;
import java.util.List;

@ConfigurationProperties("soalku.protection")
@Validated
public class ApiProtectionProperties {
    @NotEmpty private List<String> allowedOriginPatterns=List.of("http://localhost:[*]","http://127.0.0.1:[*]","https://soalku26.vercel.app");
    @Min(1) private int loginPerIdentityMinute=10;
    @Min(1) private int loginPerAddressMinute=120;
    @Min(1) private int registerPerAddressMinute=30;
    @Min(1) private int aiPerAccountMinute=12;
    public List<String> getAllowedOriginPatterns(){return allowedOriginPatterns;}
    public void setAllowedOriginPatterns(List<String> values){allowedOriginPatterns=List.copyOf(values);}
    public int getLoginPerIdentityMinute(){return loginPerIdentityMinute;}
    public void setLoginPerIdentityMinute(int value){loginPerIdentityMinute=value;}
    public int getLoginPerAddressMinute(){return loginPerAddressMinute;}
    public void setLoginPerAddressMinute(int value){loginPerAddressMinute=value;}
    public int getRegisterPerAddressMinute(){return registerPerAddressMinute;}
    public void setRegisterPerAddressMinute(int value){registerPerAddressMinute=value;}
    public int getAiPerAccountMinute(){return aiPerAccountMinute;}
    public void setAiPerAccountMinute(int value){aiPerAccountMinute=value;}
}
