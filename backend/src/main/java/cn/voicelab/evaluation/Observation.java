package cn.voicelab.evaluation;

import cn.voicelab.control.Timeline;
import java.util.List;

// 文本规则、可听时序、执行状态各自保存，避免把缺少证据归为通过。
public record Observation(String verdict,Boolean matched,Integer firstMs,Integer stopMs,int durationMs,
                          int lagMs,String heard,String answer,String error,List<Timeline.Event> events,List<Timing> turns) {
    public record Timing(int turn,int endMs,Integer voiceMs,Integer waitMs) {}
    public boolean good(){return verdict.equals("PASS") || verdict.equals("TIMELY");}
    public List<Timing> timings(){
        if(turns!=null)return turns;
        return firstMs==null?List.of():List.of(new Timing(1,0,null,firstMs));
    }
}
