package cn.voicelab.evaluation;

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
        // 至少 3 帧落在连续 100 ms 内，孤立点击和微弱尾音只作复听提示。
        int oldest=-1,previous=-1;
        for(int i=busy.nextSetBit(frame(from));i>=0 && i*FRAME_MS<until;i=busy.nextSetBit(i+1)){
            if(oldest>=0 && (i-oldest)*FRAME_MS<100)return oldest*FRAME_MS;
            oldest=previous;previous=i;
        }
        return -1;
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
