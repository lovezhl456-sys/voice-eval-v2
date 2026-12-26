package cn.voicelab.evaluation;

import cn.voicelab.control.Timeline;
import cn.voicelab.control.TraceLog;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.util.List;

// 文本规则、可听时序、执行状态各自保存，避免把缺少证据归为通过。
public record Observation(String verdict,Boolean matched,Integer firstMs,Integer stopMs,int durationMs,
                          int lagMs,String heard,String answer,String error,List<Timeline.Event> events,List<Timing> turns,
                          @JsonInclude(JsonInclude.Include.NON_NULL) TraceLog.Snapshot trace) {
    // 兼容历史、演示和紧凑投影。原判据生成后才附加旁路证据。
    public Observation(String verdict,Boolean matched,Integer firstMs,Integer stopMs,int durationMs,
                       int lagMs,String heard,String answer,String error,List<Timeline.Event> events,List<Timing> turns){
        this(verdict,matched,firstMs,stopMs,durationMs,lagMs,heard,answer,error,events,turns,null);
    }
    Observation traced(TraceLog.Snapshot snapshot){
        return snapshot==null?this:new Observation(verdict,matched,firstMs,stopMs,durationMs,lagMs,
                heard,answer,error,events,turns,snapshot);
    }
    public record Timing(int turn,int endMs,Integer voiceMs,Integer waitMs) {}
    public boolean good(){return verdict.equals("PASS") || verdict.equals("TIMELY");}
    public List<Timing> timings(){
        if(turns!=null)return turns;
        return firstMs==null?List.of():List.of(new Timing(1,0,null,firstMs));
    }
}
