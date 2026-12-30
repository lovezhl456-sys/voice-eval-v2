package cn.voicelab.systems.probe;

import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.DeserializationFeature;
import java.util.*;
import static cn.voicelab.systems.probe.OutboundRoute.Line;
import static cn.voicelab.common.Problem.require;

/** 部署端登记本机出局身份，页面只选已有修订。共用原实例独占锁与目的许可，不能借新线路扩大范围。 */
final class ProbeLines {
    record Setting(String name,String caller,int rtpPort,boolean enabled) {}
    private final Map<String,Line> current=new LinkedHashMap<>();
    private final String primary;
    ProbeLines(Line line,String config){
        primary=Json.digest(line);
        current.put(primary,line);
        if(config==null||config.isBlank())return;
        Setting[] extra;
        try{
            extra=Json.MAPPER.readerFor(Setting[].class)
                .without(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
                .with(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).readValue(config);
        }catch(Exception ex){throw new Problem("附加出局线路配置格式无效");}
        require(extra!=null&&extra.length<=16,"可配置最多 16 条附加线路");
        var names=new HashSet<>(Set.of(line.name()));
        var ports=new HashSet<>(Set.of(line.rtpPort()-2,line.rtpPort()));
        for(var a:extra){
            require(a!=null,"请检查出局线路配置");
            if(!a.enabled())continue;
            var name=Problem.label(a.name(),48,"线路名称");
            require(names.add(name),"出局线路名重复");
            require(a.caller()!=null&&a.caller().matches("[0-9]{2,16}"),"出局主叫须为 2 至 16 位数字");
            require(a.rtpPort()>=1024&&a.rtpPort()<=65534&&a.rtpPort()%2==0&&ports.add(a.rtpPort()),
                    "请为各线路配置不同且可用的偶数 RTP 端口");
            var profile=new Line(name,line.bind(),line.advertise(),a.rtpPort(),a.caller(),line.timeoutMs(),line.maxMs(),line.guardMs(),line.policy());
            current.put(Json.digest(profile),profile);
        }
    }
    String revision(String requested){return requested==null||requested.isBlank()?primary:requested;}
    Line get(String revision){return current.get(revision(revision));}
    Map<String,Line> all(){return Collections.unmodifiableMap(current);}
}
