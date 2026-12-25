package cn.voicelab.evaluation;

import cn.voicelab.control.Timeline;
import java.util.*;
import static cn.voicelab.audio.Audio.FRAME_MS;
import static cn.voicelab.evaluation.TurnTiming.Result;

// 以同一次实际播报为边界。短暂静音不代表回答结束，但不能把另一次起播算作旧声。
record PlaybackEvidence(List<Timeline.Event> events,VoiceFrames assistant,VoiceFrames caller,int duration){
    private static final int GAP=400, STOP_LIMIT=800;

    private int next(int from,String kind){
        for(var event:events)if(event.ms()>=from && kind.equals(event.type()))return event.ms();
        return Integer.MAX_VALUE;
    }
    private int playingBefore(int at){
        int playing=-1;
        for(var e:events){
            if(e.ms()>=at)break;
            switch(e.type()){
                case "play.start" -> playing=e.ms();
                case "play.end","play.clear" -> playing=-1;
            }
        }
        return playing;
    }
    Result judge(String action,int start,int end){
        int joint=caller.together(assistant).millis(start,end);
        int playing=playingBefore(start),prev=assistant.last(start);
        int next=next(start,"play.start"),clear=next(start,"play.clear"),natural=next(start,"play.end");
        int limit=Math.min(next,Math.min(clear,natural));
        boolean stoppedBefore=events.stream().anyMatch(e->e.ms()<start && e.ms()>=prev &&
                ("play.end".equals(e.type()) || "play.clear".equals(e.type())));
        boolean prior=prev>=0 && prev+FRAME_MS>=start-GAP && !stoppedBefore && playing<=prev;
        boolean exact=prior && prev+FRAME_MS>=start;
        int post=assistant.first(start,Math.min(limit,start+GAP));
        boolean gap=!exact && prior && playing>=0 && post>=start && post-prev-FRAME_MS<=GAP
                && assistant.sustained(Math.max(playing,start-700),start)
                && assistant.sustained(post,Math.min(post+240,limit));
        if(!exact&&!gap){
            boolean uncertain=prior && (playing>=0 || post>=start);
            return new Result(action,start,end,uncertain?"REVIEW":"NO_OVERLAP",
                    uncertain?"起点落在短暂停顿，无法确认旧回答是否继续":"未确认客户起声时有旧回答在播，未触发本项",
                    start,null,joint,null,false,false);
        }
        if(!caller.sustained(start-140,end+140))
            return new Result(action,start,end,"REVIEW","选定位置缺少可核对的客户声音",start,null,joint,null,gap,false);

        // 清空事件可能到达时当前媒体帧已出队。只容纳该帧，不把新一轮首声当成旧回答。
        int exit=limit==Integer.MAX_VALUE || limit==next ? limit : Math.min(next,limit+FRAME_MS);
        int last=assistant.last(exit);
        int stop=Math.max(0,last+FRAME_MS-start);
        boolean clipped=last+FRAME_MS>=duration && limit>=duration;
        boolean cleared=clear<=end+500 && clear<=natural && clear<=next;
        String note=gap?"同一回答跨过 "+(post-prev-FRAME_MS)+" ms 间隙。":"";
        String verdict;
        if("STOP".equals(action)){
            note+="旧回答末声距客户开口"+(clipped?"至少 ":" ")+stop+" ms";
            if(stop>STOP_LIMIT)verdict="MISSED";
            else if(cleared || next<=end+500 && next<natural){
                verdict="TIMELY";note+=cleared?"，已有清空事件":"，已切换回答";
            }else{
                verdict="REVIEW";note+="，缺少清空或切换证据";
            }
        }else if(cleared){
            verdict="MISSTOP";note+="附和期间或紧随其后清空了旧回答";
        }else if(assistant.sustained(end,Math.min(exit,end+600))){
            verdict="TIMELY";note+="附和结束后同一回答仍在播报";
        }else{
            verdict="REVIEW";note+="无法区分自然结束和误停，需复听";
        }
        return new Result(action,start,end,verdict,note,start,null,joint,stop,gap,clipped);
    }
}
