package cn.voicelab.evaluation;

import cn.voicelab.audio.Audio;
import cn.voicelab.control.Timeline;
import java.util.*;

public record Recording(Observation observation,short[] caller,short[] assistant) {
    static Recording demo(int i,String id) {
        boolean baseline=id.equals("demo-base"), candidate=id.equals("demo-change");
        boolean timeout=candidate && i==1;
        boolean correct=!timeout && (baseline ? i!=5 && i!=10 : !candidate || i!=3);
        int wait=candidate && (i==8 || i==19)?3280:350+i%5*85;
        boolean up=i%2==0;
        String label=timeout?"":((up==correct)?"上行":"下行");
        short[] input=Audio.tone(320+i*8,up);
        int start=330+wait;
        int ms=timeout?4000:start+360;
        short[] output=new short[ms*16];
        var events=new ArrayList<Timeline.Event>();
        events.add(new Timeline.Event(0,"input","合成双音 · "+(up?"上行":"下行")));
        if(!timeout) {
            var y=Audio.tone(500+i*6,up==correct);
            System.arraycopy(y,0,output,start*16,y.length);
            events.add(new Timeline.Event(start,"output","示例回应 · "+label));
        }else events.add(new Timeline.Event(ms,"timeout","示例超时"));
        String verdict=timeout?"ERROR":!correct?"WRONG":wait>3000?"LATE":"PASS";
        var observation=new Observation(verdict,timeout?null:correct,timeout?null:wait,null,ms,0,"",label,
                timeout?"示例超时":"",events,List.of(new Observation.Timing(1,330,timeout?null:start,timeout?null:wait)));
        return new Recording(observation,Arrays.copyOf(input,output.length),output);
    }
}
