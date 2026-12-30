package cn.voicelab.phone;

import cn.voicelab.common.Json;
import cn.voicelab.systems.probe.OutboundRoute;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.*;
import static cn.voicelab.common.Problem.require;

@Configuration
class ProbeLine {
    @Bean Set<String> allowedProbeEndpoints(@Value("${voice.probe.allow:}") String raw){
        var allowed=new TreeSet<String>();
        for(String item:raw.split(",")){
            String value=item.strip();
            if(value.isEmpty())continue;
            int colon=value.indexOf(':');
            if(colon<0)allowed.add(OutboundRoute.ipv4(value,"线路许可"));
            else allowed.add(OutboundRoute.parse("sip:"+value).uri().substring(4));
        }
        return Collections.unmodifiableSet(allowed);
    }
    @Bean OutboundRoute.Line fixedLine(PhoneConfig phone,Set<String> allowedProbeEndpoints,
            @Value("${voice.probe.timeout-ms:12000}") int timeout,
            @Value("${voice.probe.guard-ms:20}") int guard){
        require(timeout>=500&&timeout<=90000&&guard>=1&&guard<=20,"请检查拨测应答期限及送帧保护上限");
        return new OutboundRoute.Line("本机 SIP / UDP",phone.bind(),phone.advertise(),phone.rtpStart()+2,
                phone.extension(),timeout,180000,guard,Json.digest(new TreeSet<>(allowedProbeEndpoints)));
    }
}
