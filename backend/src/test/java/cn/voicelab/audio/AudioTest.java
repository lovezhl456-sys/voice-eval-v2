package cn.voicelab.audio;

import cn.voicelab.common.Problem;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class AudioTest {
    @Test void exactPcmRoundTripAndDamagedHeader(){
        short[] source=Audio.tone(550,true);
        var file=Audio.wav(source);
        assertArrayEquals(source,Audio.decode(file));
        file[4]=0;
        assertThrows(Problem.class,()->Audio.decode(file));
        assertThrows(Problem.class,()->Audio.decode(new byte[0]));
    }
    @Test void alignedSampleCountAndSaturatedMix(){
        short[] samples=Audio.tone(280,false);
        assertEquals(samples.length/2,Audio.convert(samples,16000,8000).length);
        assertArrayEquals(new short[]{32767,-32768,10},Audio.mix(
                new short[]{30000,-31000},new short[]{3000,-5000,10}));
    }
}
