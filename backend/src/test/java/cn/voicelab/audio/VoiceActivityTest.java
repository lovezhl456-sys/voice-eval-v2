package cn.voicelab.audio;

import java.util.Arrays;
import java.util.BitSet;
import java.util.Random;
import org.junit.jupiter.api.Test;
import static cn.voicelab.audio.Audio.*;
import static org.junit.jupiter.api.Assertions.*;

class VoiceActivityTest {
    @Test void endDoesNotUseFramesBeforeIt(){
        var clip=new short[6*SAMPLES];
        Arrays.fill(clip,(short)100);
        assertEquals(60,VoiceActivity.sustainedStart(clip,60));
        assertEquals(-1,VoiceActivity.sustainedStart(clip,61));
        assertEquals(-1,VoiceActivity.sustainedStart(clip,120));
        Arrays.fill(clip,(short)99);
        assertEquals(-1,VoiceActivity.sustainedStart(clip,0));
    }
    @Test void thirdFrameMustStartWithinOneHundredMs(){
        var frames=new BitSet();
        frames.set(1);frames.set(3);frames.set(6);
        assertEquals(-1,VoiceActivity.sustainedStart(frames,0,180));
        frames.set(5);
        assertEquals(-1,VoiceActivity.sustainedStart(frames,0,100));
        assertEquals(20,VoiceActivity.sustainedStart(frames,0,101));
        assertEquals(60,VoiceActivity.sustainedStart(frames,21,180));
    }
    @Test void slicedTrackAndScoringFramesAgree(){
        var random=new Random(912);
        for(int trial=0;trial<150;trial++){
            int duration=101+random.nextInt(5000);
            short[] clip=new short[16*duration];
            BitSet busy=new BitSet();
            for(int i=0;i<clip.length;i+=SAMPLES){
                if(random.nextInt(4)==0)
                    Arrays.fill(clip,i,Math.min(i+SAMPLES,clip.length),(short)(98+random.nextInt(30)));
                if(level(frame(clip,i))>=100)busy.set(i/SAMPLES);
            }
            int from=random.nextInt(duration+1);
            // 独立按每个 100 ms 区间计数，并考虑最后不足一帧时的补零。
            int expected=-1;
            for(int f=(from+19)/20;f*20<duration;f++){
                if(busy.get(f)&&busy.get(f,f+5).cardinality()>=3){expected=f*20;break;}
            }
            assertEquals(expected,VoiceActivity.sustainedStart(clip,from));
        }
    }
}
