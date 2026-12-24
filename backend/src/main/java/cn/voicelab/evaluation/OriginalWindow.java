package cn.voicelab.evaluation;

import cn.voicelab.control.Timeline;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import static cn.voicelab.audio.Audio.FRAME_MS;

// 题目包含整段原声。按标注时间和实际播出帧对齐，不用转写到达时间推断起声。
final class OriginalWindow {
    private final JsonNode rule;
    private final Timeline log;
    private final List<Integer> frames=new ArrayList<>();
    final int endMs;
    private static int ms(JsonNode s){return (int)Math.round(s.asDouble()*1000);}

    OriginalWindow(JsonNode rule,Timeline log){
        this.rule=rule;
        this.log=log;
        endMs=(int)Math.ceil((rule.path("duration_s").asDouble()+rule.path("tail_s").asDouble())*1000);
        log.record(new Timeline.Event(0,"window.start",rule.path("action").asText()+" · 原声及尾部共观察 "+endMs+" ms"));
    }

    void voiced(int at){frames.add(at);}

    private record Reply(int start,int end) {}
    private List<Reply> delivered(){
        // 一次回复可在静音后续播。只有新回复真正进入播放队列才切分回答。
        int[] starts=log.events().stream().filter(e->e.type().equals("play.start"))
                .mapToInt(Timeline.Event::ms).sorted().toArray();
        var list=new ArrayList<Reply>();
        int cursor=0,first=-1,end=-1;
        for(int at:frames){
            while(cursor<starts.length && starts[cursor]<=at){
                if(first>=0)list.add(new Reply(first,end));
                first=-1;cursor++;
            }
            if(first<0)first=at;
            end=at+FRAME_MS;
        }
        if(first>=0)list.add(new Reply(first,end));
        return list;
    }

    private void mark(int at,String key,String text){log.record(new Timeline.Event(at,"window."+key,text));}

    Observation finish(int duration,int lag,String error,String heard,String answer){
        var turns=new ArrayList<Observation.Timing>();
        var replies=delivered();
        var cue=rule.path("cue");
        var ends=rule.path("ends");
        var action=rule.path("action").asText();
        boolean hold=action.equals("等待"),barge=action.equals("插话");
        int start=cue.isArray()?ms(cue.get(0)):Integer.MAX_VALUE;
        int finish=cue.isArray()?ms(cue.get(1)):Integer.MAX_VALUE;
        boolean hasFirst=!ends.isEmpty() && ms(ends.get(0))<start;
        boolean early=false,late=false,missing=false;
        Integer stop=null;
        boolean covered=frames.stream().anyMatch(at->at<=start&&start<at+FRAME_MS);
        for(Reply r:replies){
            boolean before=hasFirst && r.start<ms(ends.get(0));
            boolean during=barge && start<=r.start && r.start<finish;
            if(before||during||hold){
                early=true;
                mark(r.start,"early",hold?"等待期内发声":"标注句末之前起声");
            }
            for(var gap:rule.path("holds")){
                if(ms(gap.get(0))<=r.start && r.start<ms(gap.get(1))){
                    early=true;mark(r.start,"pause","标注停顿内起声");
                }
            }
            if(covered && r.start<=start && start<r.end)stop=r.end-start;
        }
        for(var point:ends){
            int end=ms(point),upper=end<start?start:Integer.MAX_VALUE;
            Integer at=replies.stream().map(Reply::start).filter(t->end<=t && t<upper).findFirst().orElse(null);
            Integer delay=at==null?null:at-end;
            int n=turns.size()+1;
            turns.add(new Observation.Timing(n,end,at,delay));
            mark(end,"end","第 "+n+" 个标注句末 · "+(at==null?"未确认新回答":"首声等待 "+delay+" ms"));
            missing|=at==null;
            late|=delay!=null && delay>3000;
        }
        if(cue.isArray())mark(start,"cue",action+(stop==null?" · 未形成实播重叠":" · 原回答尾音 "+stop+" ms"));
        boolean stopped=log.events().stream().anyMatch(e->e.type().equals("play.clear")&&e.ms()>=start&&e.ms()<=finish+500);
        boolean clipped=!frames.isEmpty()&&frames.get(frames.size()-1)+FRAME_MS>=duration;
        if(clipped)mark(duration,"clipped","观察结束时仍有播音，需复核截断位置");
        if(duration<endMs && error.isBlank())error="未完成原声观察时长";
        String verdict;
        if(!error.isBlank())verdict="ERROR";
        else if(early)verdict="EARLY";
        else if(hold)verdict="PASS";
        else if(cue.isArray() && stop==null)verdict="NO_OVERLAP";
        else if(clipped)verdict="REVIEW";
        else if(action.equals("附和") && stopped)verdict="MISSTOP";
        else if(barge && stop!=null && stop>800)verdict="MISSED";
        else if(replies.isEmpty())verdict="SILENT";
        else if(missing)verdict="REVIEW";
        else if(late)verdict="LATE";
        else if(ends.isEmpty()||action.equals("停讲")||action.equals("附和"))verdict="REVIEW";
        else verdict="TIMELY";
        return new Observation(verdict,null,turns.isEmpty()?null:turns.get(0).waitMs(),stop,duration,lag,heard,answer,error,
                log.events().stream().sorted(Comparator.comparingInt(Timeline.Event::ms)).toList(),turns);
    }
}
