package cn.voicelab.evaluation;

import cn.voicelab.audio.VoiceActivity;
import cn.voicelab.common.Json;
import cn.voicelab.control.Timeline;
import cn.voicelab.library.Sample;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import static cn.voicelab.audio.Audio.*;

// 实时计分和历史双轨复核共用一份规则。只能读取声音、播放事件和已冻结的判据。
public final class TurnTiming {
    public static final String VERSION="audio-9.2";
    public static final String LEGACY="audio-9.1";
    private static final Set<String> ACTIONS=Set.of("WAIT","STOP","CONTINUE");
    public record Result(String action,int startMs,int endMs,String verdict,String detail,
                         int focusMs,Integer resumeEndMs,int overlapMs,Integer stopMs,
                         boolean bridged,boolean lowerBound,boolean requireReply,Integer replyAtMs) {
        Result(String action,int start,int end,String verdict,String detail,int focus,Integer resume,int overlap,
               Integer stop,boolean bridged,boolean lowerBound){
            this(action,start,end,verdict,detail,focus,resume,overlap,stop,bridged,lowerBound,false,null);
        }
    }
    public record Shift(int offsetMs,String verdict) {}
    public record Review(Result result,List<Shift> changes) {}

    private final String action;
    private final int start,end,clipEnd,confirmed;
    private final boolean pauseOnly,requireReply;
    private final VoiceFrames caller=new VoiceFrames(), assistant=new VoiceFrames();

    TurnTiming(JsonNode event,int duration){
        action=event.path("action").asText();
        start=event.path("start").asInt();
        end=event.path("end").asInt();
        clipEnd=duration;
        confirmed=event.path("resumeEnd").asInt();
        pauseOnly=event.path("pauseOnly").asBoolean(false);
        requireReply=event.path("requireReply").asBoolean();
    }
    static boolean supports(JsonNode event){
        return event.path("v").asInt()==1 && ACTIONS.contains(event.path("action").asText());
    }
    public static boolean applies(Sample sample){
        String rule=sample.spec().rule();
        return "USER".equals(sample.source()) && rule!=null && !rule.isBlank()
                && supports(Json.parse(rule).path("labelEvent"));
    }
    public static boolean needsResponse(Sample sample){
        return applies(sample)&&Json.parse(sample.spec().rule()).path("labelEvent").path("requireReply").asBoolean();
    }
    // 复核不重新开通话，也不采用旧判词、回答内容、旧标签提示或人工意见。
    public static Result replay(Sample sample,short[] caller,short[] assistant,List<Timeline.Event> events){
        return review(sample,caller,assistant,events).result();
    }
    public static Review review(Sample sample,short[] caller,short[] assistant,List<Timeline.Event> events){
        if(!applies(sample))throw new IllegalArgumentException("只支持等待、打断或附和题");
        var timing=new TurnTiming(Json.parse(sample.spec().rule()).path("labelEvent"),sample.spec().durationMs());
        int duration=caller.length/16;
        if(caller.length!=assistant.length || caller.length%SAMPLES!=0 || duration<timing.through())
            throw new IllegalArgumentException("双轨或观察窗口不完整");
        for(int at=0;at<caller.length;at+=SAMPLES){
            if(VoiceActivity.voiced(frame(caller,at)))timing.input(at/16);
            if(VoiceActivity.voiced(frame(assistant,at)))timing.output(at/16);
        }
        return timing.inspect(duration,events);
    }
    int through(){return clipEnd+(requireReply?5500:"WAIT".equals(action)?200:1200);}
    void input(int at){caller.add(at);}
    void output(int at){assistant.add(at);}
    Review inspect(int duration,List<Timeline.Event> events){
        var play=events.stream().filter(e->e.type().startsWith("play."))
                .sorted(Comparator.comparingInt(Timeline.Event::ms)).toList();
        if(action.equals("WAIT"))return new Review(waitForTurn(play),List.of());
        var playback=new PlaybackEvidence(play,assistant,caller,duration);
        Result main=playback.judge(action,start,end);
        var changes=new ArrayList<Shift>();
        for(int offset:new int[]{-100,-50,50,100}){
            if(start+offset<0 || start+offset>=end)continue;
            var other=playback.judge(action,start+offset,end);
            if(!other.verdict().equals(main.verdict()))changes.add(new Shift(offset,other.verdict()));
        }
        return new Review(main,List.copyOf(changes));
    }
    private Result waiting(String verdict,int at,String why,Integer finish,int overlap){
        return new Result(action,start,end,verdict,why,at,finish,overlap,null,false,false,requireReply,null);
    }
    private Result waitForTurn(List<Timeline.Event> play){
        int resume=pauseOnly?0:confirmed>end?Math.min(confirmed,clipEnd):caller.continuationEnd(end,clipEnd);
        boolean voice=resume>end && caller.sustained(end,resume);
        var joint=caller.together(assistant);
        int both=voice?joint.millis(end,resume):0;
        Integer until=voice?resume:null;
        int early=assistant.first(start,end);
        int prior=assistant.last(start);
        boolean inProgress=prior>=0 && prior+FRAME_MS>=start;
        boolean starts=play.stream().anyMatch(e->"play.start".equals(e.type()) && e.ms()>=start && e.ms()<end);
        if(inProgress && !starts)
            return waiting("REVIEW",start,"进入停顿前已有播报，需区分旧回答和新起声",until,both);
        if(early>=0)return waiting("EARLY",early,"确认的等待区间内已起声",until,both);
        if(pauseOnly)return waiting("TIMELY",end,"指定的停顿区间内未起声，本题未要求检查续说",null,0);
        if(!voice){
            return waiting("REVIEW",end,"等待期间没有起声，但未找到可核对的客户续说，请核对等待终点和选区",null,0);
        }
        if(joint.sustained(end,resume))
            return waiting("EARLY",joint.first(end,resume),"停顿结束后用户仍在说话，助手提前开口，双方同时有声 "+both+" ms",until,both);
        int at=assistant.first(end,resume);
        if(at>=0)
            return waiting("REVIEW",at,"续说期间检测到短声或间隙起声，缺少连续重叠证据",until,both);
        if(!requireReply)return waiting("TIMELY",end,"等待和续说期间均没有检测到助手起声，仅核对等待",until,0);
        return checkResponse(resume);
    }
    private Result checkResponse(int resume){
        // 续说末尾另有完整语段时，不能把针对后一句的回答记到本句。
        if(caller.sustained(resume,clipEnd))return waiting("REVIEW",resume,"已通过等待检查，句末之后还有客户声音，请核对选区或指定续说终点",resume,0);
        int at=assistant.sustainedStart(resume,through());
        if(at<0){
            int tick=assistant.first(resume,through());
            if(tick>=0)return waiting("REVIEW",tick,"已通过等待检查，之后仅有短声，无法确定是否接话",resume,0);
            return waiting("SILENT",resume,"已通过等待检查，续说结束后未检测到助手接话",resume,0);
        }
        int delay=at-resume;
        return new Result(action,start,end,delay>3000?"LATE":"TIMELY","已通过等待检查，续说结束后 "+delay+" ms 接话"+
                (delay>3000?"，超过 3 秒":""),at,resume,0,null,false,false,true,at);
    }
}
