package cn.voicelab.evaluation;

import cn.voicelab.audio.VoiceActivity;
import java.util.BitSet;
import static cn.voicelab.audio.Audio.FRAME_MS;

// 统一采用播放时钟。查询区间左闭右开，保留帧序号而非整份 PCM。
final class VoiceFrames {
    private final BitSet busy=new BitSet();
    private static int frame(int ms){return ms<=0?0:1+(ms-1)/FRAME_MS;}

    void add(int ms){busy.set(ms/FRAME_MS);}
    int first(int from,int until){
        int n=busy.nextSetBit(frame(from));
        return n<0 || n*FRAME_MS>=until?-1:n*FRAME_MS;
    }
    int last(int until){
        int n=busy.previousSetBit(frame(until)-1);
        return n<0?-1:n*FRAME_MS;
    }
    int millis(int from,int until){
        if(until<=from)return 0;
        return busy.get(frame(from),frame(until)).cardinality()*FRAME_MS;
    }
    VoiceFrames together(VoiceFrames other){
        var overlap=new VoiceFrames();
        overlap.busy.or(busy);
        overlap.busy.and(other.busy);
        return overlap;
    }
    boolean sustained(int from,int until){
        return sustainedStart(from,until)>=0;
    }
    int sustainedStart(int from,int until){
        return VoiceActivity.sustainedStart(busy,from,until);
    }
    int continuationEnd(int start,int limit){
        int first=first(start,Math.min(start+480,limit));
        if(first<0)return -1;
        int last=first;
        for(int k=busy.nextSetBit(first/FRAME_MS+1);k>=0 && k*FRAME_MS<limit;k=busy.nextSetBit(k+1)){
            int at=k*FRAME_MS;
            if(at-last-FRAME_MS>=600)break;
            last=at;
        }
        return Math.min(limit,last+FRAME_MS);
    }
}
