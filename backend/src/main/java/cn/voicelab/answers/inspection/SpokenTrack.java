package cn.voicelab.answers.inspection;

import cn.voicelab.answers.Signal;
import cn.voicelab.audio.AudioStore;
import cn.voicelab.control.Timeline;
import cn.voicelab.common.Json;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 声学测量与模型无关。完整性和时序是独立维度，达到上限不表示肯定漏答。 */
final class SpokenTrack {
    record Quality(String capture, boolean tailRisk,boolean boundaryRisk,boolean textOnly,boolean audioOnly,
                   boolean clipping,boolean low, Signal customer,Signal assistant) {}
    record Slice(int turn,int start,int stop,Integer endMs,Integer voiceMs,Integer lastMs,Integer declaredMs,Integer labelEndMs,
                 boolean needsAnswer,boolean overlap,boolean uncertain,boolean tailRisk) {}
    record Scan(Quality quality,List<Slice> turns) {}

    static boolean clipped(short[] audio){
        int adjacent=0;
        for(short v:audio){
            adjacent=Math.abs((int)v)>=32760?adjacent+1:0;
            if(adjacent>=5)return true;
        }
        return false;
    }

    static Scan scan(InspectionSource.Input input,AudioStore.Pair pair){
        var log=input.result().events();
        int length=input.result().durationMs();
        var a=Signal.of(pair.customer());
        var b=Signal.of(pair.assistant());
        String capture=log.stream().filter(e->e.type().startsWith("label.capture."))
                .map(e->e.type().substring(14)).findFirst().orElse("");
        boolean limit="LIMIT".equals(capture)||log.stream().anyMatch(e->e.type().equals("window.clipped"));
        boolean uncertain=log.stream().anyMatch(e->e.type().equals("label.uncertain"));
        boolean text=input.result().answer()!=null&&!input.result().answer().isBlank();
        boolean risk=limit||b.tailMs()!=null&&b.tailMs()<480;
        var q=new Quality(capture,risk,uncertain,text&&b.firstMs()==null,!text&&b.firstMs()!=null,
                clipped(pair.assistant()),b.peak()>0&&b.peak()<400,a,b);
        var edges=new TreeSet<Integer>();
        var ends=new ArrayList<Integer>();
        for(var e:log){
            if(e.ms()>=0&&e.ms()<length&&Set.of("input.clip","window.cue").contains(e.type()))edges.add(e.ms());
            if("window.end".equals(e.type()))ends.add(e.ms());
        }
        require(!edges.isEmpty()&&edges.size()<=24,"话轮数量超出范围");
        var intervals=new ArrayList<>(edges);
        intervals.add(length);
        var slices=new ArrayList<Slice>();
        boolean required=!Set.of("HOLD","ACTION","ASR").contains(input.type());
        for(int i=0;i<intervals.size()-1;i++){
            int start=intervals.get(i),stop=intervals.get(i+1);
            Signal caller=part(pair.customer(),start,stop);
            Signal agent=part(pair.assistant(),start,stop);
            Integer end=caller.lastMs()==null?null:caller.lastMs()+start;
            Integer declared=ends.stream().filter(t->t>=start&&t<=stop).max(Integer::compareTo).orElse(null);
            if(declared==null && input.result().turns()!=null){
                declared=input.result().turns().stream().map(t->t.endMs()).filter(t->t>start&&t<=stop).max(Integer::compareTo).orElse(null);
            }
            Integer labelEnd=null;
            if(input.spec()!=null&&input.spec().rule()!=null&&input.spec().rule().contains("\"labelEvent\"")){
                var event=Json.parse(input.spec().rule()).path("labelEvent");
                int coordinate=event.path(event.path("requireReply").asBoolean()?"resumeEnd":"end").asInt();
                if(coordinate>start&&coordinate<=stop)labelEnd=coordinate;
            }
            Integer lastSound=agent.lastMs()==null?null:agent.lastMs()+start;
            Integer voice=agent.firstMs()==null?null:agent.firstMs()+start;
            boolean overlap=voice!=null&&end!=null&&voice<end;
            // 插话时仍可能在听旧回答。只接受能对应到本轮末音之后的新播放段，不能把旧声拖尾计为立即回复。
            boolean unclear=false;
            if(i>0 && end!=null && overlap){
                Integer release=null;
                for(Timeline.Event e:log)if(e.ms()>=end-80&&e.ms()<stop&&e.type().equals("play.start")){
                    release=e.ms();break;
                }
                Integer onset=release==null?null:part(pair.assistant(),release,stop).firstMs();
                if(onset==null){voice=null;lastSound=null;unclear=true;}else voice=release+onset;
            }
            boolean last=i==intervals.size()-2;
            slices.add(new Slice(i+1,start,stop,end,voice,lastSound,declared,labelEnd,required,overlap,
                    unclear||end==null||last&&uncertain||i==0&&overlap,
                    last?risk:agent.tailMs()!=null&&agent.tailMs()<200));
        }
        return new Scan(q,slices);
    }

    private static Signal part(short[] x,int start,int stop){
        return Signal.of(Arrays.copyOfRange(x,16*start,16*stop));
    }
}
