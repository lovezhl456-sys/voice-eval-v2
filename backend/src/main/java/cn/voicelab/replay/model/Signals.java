package cn.voicelab.replay.model;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Json;
import cn.voicelab.library.Sample;
import java.util.*;
import static cn.voicelab.replay.model.Scene.*;

public final class Signals {
    private Signals(){}
    public static short[] pcm(Event e,Protocol transport){
        short[] samples=new short[e.samples()];
        int offset=0;
        for(Signal s:e.signal()){
            if(s.hz()==0)Arrays.fill(samples,offset,offset+s.samples(),(short)s.level());
            else for(int i=0;i<s.samples();i++)samples[offset+i]=s.at(i,transport==Protocol.QUEUE?16000:24000);
            offset+=s.samples();
        }
        return samples;
    }
    public static short[] caller(Scene scene){
        short[] x=new short[scene.frames()*Audio.SAMPLES];
        Arrays.fill(x,0,Math.min(x.length,scene.cueMs()*16+(scene.stop()==Stop.REPLY?3200:0)),(short)1500);
        return x;
    }
    public static Sample sample(Scene scene){
        int duration=scene.frames()*20;
        boolean reply=scene.stop()==Stop.REPLY;
        var rule=reply?Map.of("labelEvent",Map.of("v",1,"action","REPLY","start",scene.cueMs(),
                "end",Math.min(duration,scene.cueMs()+200),"captureReply",true,"finishPending",true)):
                Map.of("audio_window",Map.of("duration_s",duration/1000.0,"action","回答","ends",List.of(scene.cueMs()/1000.0)));
        return new Sample("synthetic","合成信号","SINGLE",scene.identity(),new Sample.Spec(
                List.of("input"),"","",0,duration,"pcm",Json.write(rule)),reply?"USER":"BENCH",null);
    }
}
