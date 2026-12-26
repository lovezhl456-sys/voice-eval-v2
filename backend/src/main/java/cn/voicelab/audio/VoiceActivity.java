package cn.voicelab.audio;

import java.util.BitSet;
import static cn.voicelab.audio.Audio.*;

/** 只判断帧能量，不推断语义或话轮。选区预览和双轨复核使用相同的帧边界。 */
public final class VoiceActivity {
    private VoiceActivity(){}

    public static boolean voiced(short[] frame){return voicedLevel(level(frame));}
    public static boolean voicedLevel(int value){return value>=100;}

    private static int firstFrame(int ms){return ms<=0?0:1+(ms-1)/FRAME_MS;}

    // 至少 3 帧落在连续 100 ms 内，孤立点击和微弱尾音只作复听提示。
    public static int sustainedStart(BitSet frames,int from,int until){
        int oldest=-1,previous=-1;
        for(int i=frames.nextSetBit(firstFrame(from));i>=0 && i*FRAME_MS<until;i=frames.nextSetBit(i+1)){
            if(oldest>=0 && (i-oldest)*FRAME_MS<100)return oldest*FRAME_MS;
            oldest=previous;previous=i;
        }
        return -1;
    }

    // PCM 的零点是回放选区开头。末帧与回放一样补静音，不能把选区外的声音算进来。
    public static int sustainedStart(short[] pcm,int from){
        int until=pcm.length/(RATE/1000);
        if(from>=until)return -1;
        var frames=new BitSet();
        for(int i=firstFrame(from);i*FRAME_MS<until;i++){
            if(voiced(frame(pcm,i*SAMPLES)))frames.set(i);
        }
        return sustainedStart(frames,from,until);
    }
}
