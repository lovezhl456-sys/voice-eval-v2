package cn.voicelab.evaluation;

import cn.voicelab.audio.VoiceActivity;
import cn.voicelab.common.Json;
import cn.voicelab.control.Timeline;
import cn.voicelab.library.Sample;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import static cn.voicelab.audio.Audio.*;

final class Measurements {
    private final Sample sample;
    private final Timeline log;
    private final JsonNode metadata;
    private final OriginalWindow window;
    private final LabelWindow labeled;
    private final int[] ends, voices;
    private int index;
    int first=-1, last=-1, second=-1, oldEnd=-1, after=-1;
    private boolean overlap,waitingForAudio;
    private String captureReason="WINDOW";
    String captureReason(){return captureReason;}

    Measurements(Sample sample,Timeline log){
        this(sample,log,TurnTiming.LEGACY);
    }
    Measurements(Sample sample,Timeline log,String rules){
        this(sample,log,rules,false);
    }
    Measurements(Sample sample,Timeline log,String rules,boolean offlineAsr){
        this.sample=sample;this.log=log;
        metadata=Json.parse(sample.spec().rule().isBlank()?"{}":sample.spec().rule());
        window=sample.source().equals("BENCH") && metadata.path("audio_window").isObject()
                ? new OriginalWindow(metadata.get("audio_window"),log) : null;
        labeled=sample.source().equals("USER") && metadata.path("labelEvent").path("v").asInt()==1
                ? new LabelWindow(sample,metadata.path("labelEvent"),log,rules,offlineAsr) : null;
        int n=sample.mode().equals("BACKCHANNEL")?1:Math.max(1,sample.spec().clips().size());
        ends=new int[n]; voices=new int[n];
        Arrays.fill(ends,-1);Arrays.fill(voices,-1);
    }

    int observationEnd(){
        if(labeled!=null)return labeled.through;
        if(window!=null)return window.endMs;
        var h=metadata.path("hallufdb");
        return h.isObject()?(int)Math.ceil((h.path("duration_s").asDouble()+h.path("tail_s").asDouble())*1000):-1;
    }

    boolean observedThrough(int frameStart){
        return window==null?frameStart>=observationEnd():frameStart+FRAME_MS>=window.endMs;
    }

    boolean finishCapture(int at,java.util.function.BooleanSupplier busy){
        if(!observedThrough(at))return false;
        if(labeled==null||!ReplyCapture.enabled(metadata.path("labelEvent")))return true;
        boolean pending=metadata.path("labelEvent").path("finishPending").asBoolean();
        boolean active=busy.getAsBoolean();
        if(pending&&last<0&&active&&!waitingForAudio){
            waitingForAudio=true;
            log.add("label.buffering","原观察窗内未起声，继续采集待播回答。之后的首声不会计为按时接话");
        }
        var end=ReplyCapture.end(at,sample.spec().durationMs(),last,active,pending);
        if(end==null)return false;
        captureReason=end.name();
        if(end==ReplyCapture.End.LIMIT)log.trace.truncate(at+FRAME_MS);
        log.record(new Timeline.Event(at+FRAME_MS,"label.capture."+end.name(),end.note));
        return true;
    }

    void input(short[] x,int clip,int at){
        if(!VoiceActivity.voiced(x))return;
        if(labeled!=null)labeled.input(at);
        if(clip>0 && second<0) {
            second=at;overlap=last>=at-40 && last>=0;
            if(overlap)oldEnd=last+FRAME_MS;
            log.add("input.next","第二段来电实际起声");
        }
        if(clip<ends.length){
            index=clip;ends[clip]=at+FRAME_MS;
        }
    }

    void output(short[] y,int at){
        if(!VoiceActivity.voicedLevel(log.outputLevel(y)))return;
        if(labeled!=null)labeled.voiced(at);
        if(window!=null)window.voiced(at);
        if(first<0){first=at;log.record(new Timeline.Event(at,"output.first","收到首个有效声音"));}
        boolean previous=second>=0 && overlap && at-last<=60 && after<0;
        if(previous)oldEnd=at+FRAME_MS;
        else {
            if(second>=0 && after<0){after=at;log.record(new Timeline.Event(at,"output.next","后续回答起声"));}
            if(voices[index]<0){
                log.trace.unassignedVoice(at);
                voices[index]=at;
            }
        }
        last=at;
    }

    private List<String> texts(String kind){
        return log.events().stream().filter(e->e.type().equals(kind)).map(Timeline.Event::text).toList();
    }

    Observation result(int duration,int lag,String error) {
        return score(duration,lag,error).traced(log.trace.snapshot());
    }
    private Observation score(int duration,int lag,String error) {
        if(labeled!=null)return labeled.finish(duration,lag,error,String.join(" / ",texts("asr.final")),
                String.join(" / ",texts("answer")));
        if(window!=null)return window.finish(duration,lag,error,String.join(" / ",texts("asr.final")),
                String.join(" / ",texts("answer")));
        if(metadata.path("eot").isNumber())ends[0]=(int)Math.round(metadata.path("eot").asDouble()*1000);
        var turns=new ArrayList<Observation.Timing>();
        boolean early=false,late=false,missing=false;
        for(int i=0;i<ends.length;i++){
            if("HOLD".equals(sample.mode()) || "LIVE".equals(sample.mode()) || observationEnd()>0)break;
            Integer wait=voices[i]<0 || ends[i]<0?null:voices[i]-ends[i];
            if(wait==null)missing=true;
            else{early|=wait<0;late|=wait>3000;}
            turns.add(new Observation.Timing(i+1,ends[i],voices[i]<0?null:voices[i],wait));
        }
        for(var interval:metadata.path("holds")){
            if(first>=0 && first>=interval.path(0).asDouble()*1000 && first<interval.path(1).asDouble()*1000)
                early=true;
        }
        Integer wait=turns.isEmpty()?null:turns.get(0).waitMs();
        Integer stop=overlap && oldEnd>=0?Math.max(0,oldEnd-second):null;
        List<String> answers=texts("answer");
        String answer=String.join(" / ",answers), heard=String.join(" / ",texts("asr.final"));
        Boolean hit=answers.isEmpty() || missing || !error.isEmpty() || turns.isEmpty()?null:
                AnswerRule.check(sample,metadata,answers.get(answers.size()-1));
        var expected=metadata.path("expectations");
        if(expected.isArray() && sample.source().equals("USER")){
            boolean unknown=answers.size()!=expected.size()||missing||!error.isBlank(), mismatch=false;
            for(int n=0;n<expected.size();n++){
                var expectedText=expected.get(n).asText();
                if(expectedText.isBlank())continue;
                Boolean ok=unknown?null:AnswerRule.contains(answers.get(n),expectedText);
                unknown|=ok==null;mismatch|=Boolean.FALSE.equals(ok);
                log.add("rule.turn","第 "+(n+1)+" 轮："+(ok==null?"证据不足":ok?"命中":"未命中"));
            }
            hit=mismatch?Boolean.FALSE:unknown?null:Boolean.TRUE;
        }
        String verdict;
        if(!error.isBlank())verdict="ERROR";
        else if(sample.mode().equals("LIVE"))verdict=first<0?"SILENT":"REVIEW";
        else if(observationEnd()>0 || ends[0]<0)verdict="REVIEW";
        else if(sample.mode().equals("HOLD"))verdict=first>=0?"EARLY":"PASS";
        else if(early)verdict="EARLY";
        else if(late)verdict="LATE";
        else if(first<0)verdict="SILENT";
        else if(List.of("BARGE","BACKCHANNEL").contains(sample.mode()) && (!overlap || stop==null))verdict="NO_OVERLAP";
        else if(sample.mode().equals("BARGE") && stop>800)verdict="MISSED";
        else if(sample.mode().equals("BACKCHANNEL") && !texts("play.clear").isEmpty())verdict="MISSTOP";
        else if(missing)verdict="SILENT";
        else if(Boolean.FALSE.equals(hit))verdict="WRONG";
        else if(hit!=null)verdict="PASS";
        else verdict="TIMELY";
        return new Observation(verdict,hit,wait,stop,duration,lag,heard,answer,error,
                log.events().stream().sorted(Comparator.comparingInt(Timeline.Event::ms)).toList(),turns);
    }
}
