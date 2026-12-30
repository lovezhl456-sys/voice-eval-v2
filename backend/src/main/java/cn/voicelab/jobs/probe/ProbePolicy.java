package cn.voicelab.jobs.probe;

import cn.voicelab.common.*;
import cn.voicelab.library.probe.ProbeFlows;
import cn.voicelab.systems.probe.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import java.time.*;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 计划和立即请求共用的冻结边界。预检不连接任何远端。 */
@Service
public class ProbePolicy {
    private final ProbeRoutes routes;
    private final ProbeFlows flows;
    private final boolean manual,scheduled,worker;
    public ProbePolicy(ProbeRoutes routes,ProbeFlows flows,
            @Value("${voice.probe.manual}") boolean manual,@Value("${voice.probe.schedule}") boolean scheduled,
            @Value("${voice.worker}") boolean worker){
        this.routes=routes;this.flows=flows;this.manual=manual;this.scheduled=scheduled;this.worker=worker;
    }
    public record Choice(String targetId,int targetRevision,String lineRevision,String flowId,int flowRevision,
                         String purpose,Long reserveMicros,String sourceCallId) {}
    public record Binding(Choice choice,OutboundRoute route,String title,int frames,String pcmHash,String rulesHash,String zone) {}
    public record Limits(int daily,int total,long budgetMicros,long expiresMs) {}
    public record ScheduledBinding(Binding binding,Limits limits) {}
    public record Switches(boolean manual,boolean schedule,boolean worker) {}
    public Switches switches(){return new Switches(manual,scheduled,worker);}
    public void enabled(boolean plan){
        require(worker,"媒体执行器已关闭");
        require(plan?scheduled:manual,plan?"仅可保存，部署者未启用定期外拨":"部署者未启用单通外拨");
    }
    public static ZoneId zone(String zone){
        try{return ZoneId.of(zone);}
        catch(Exception e){throw new Problem("时区无效，请使用 Asia/Shanghai 等地区名");}
    }
    public Binding bind(Choice c,String zone,boolean lock){return build(c,zone,lock,true);}
    // 允许未开通线路先保存和核对草稿，启用和拨出绝不走此入口。
    public Binding describe(Choice c,String zone,boolean lock){return build(c,zone,lock,false);}
    private Binding build(Choice c,String zone,boolean lock,boolean executing){
        require(c!=null&&c.flowId()!=null&&c.targetId()!=null,"请选择目标与锁定流程");
        Problem.label(c.purpose(),120,"录音用途");
        require(c.reserveMicros()!=null&&c.reserveMicros()>=0&&c.reserveMicros()<=1000000000L,"每通预留须为 0 至 1000 美元，精确到微美元");
        var route=routes.resolve(c.targetId(),c.targetRevision(),c.lineRevision(),lock,executing);
        var m=flows.get(c.flowId(),c.flowRevision()).manifest();
        require(m.frames()*20<=route.line().maxMs(),"超过线路时长上限");
        return new Binding(c,route,m.draft().title(),m.frames(),m.pcmHash(),m.rulesHash(),zone(zone).getId());
    }
    public void check(Binding b,boolean plan,boolean lock){
        enabled(plan);
        if(!bind(b.choice(),b.zone(),lock).equals(b))throw new Problem(409,"已确认的拨测范围发生变化");
    }
}
