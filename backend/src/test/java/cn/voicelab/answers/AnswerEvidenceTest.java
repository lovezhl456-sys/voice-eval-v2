package cn.voicelab.answers;

import cn.voicelab.common.Problem;
import cn.voicelab.evaluation.RecordedTracks;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class AnswerEvidenceTest {
    private void frame(short[] x,int i){
        for(int n=0;n<320;n++)x[320*i+n]=(short)(n%2==0?140:-140);
    }
    @Test void ignoresFlatNoiseClicksAndTwoFrameBursts(){
        short[] x=new short[3200];
        assertEquals("SILENT",Signal.of(x).state());
        Arrays.fill(x,(short)2200);
        assertEquals("TRACE",Signal.of(x).state());
        Arrays.fill(x,(short)5);
        assertEquals(5,Signal.of(x).peak());assertFalse(Signal.of(x).audible());
        x[0]=Short.MIN_VALUE;frame(x,5);frame(x,6);
        assertFalse(Signal.of(x).audible());assertEquals(32768,Signal.of(x).peak());
    }
    @Test void countsSparseAndSustainedFramesOnceAndSeparatesTail(){
        short[] x=new short[320*34];
        for(int n:List.of(2,4,6,7,8,9))frame(x,n);
        var y=Signal.of(x);
        assertEquals(40,y.firstMs());assertEquals(200,y.lastMs());assertEquals(120,y.activeMs());
        assertEquals(480,y.tailMs());assertFalse(y.cut());
        assertTrue(Signal.of(Arrays.copyOf(x,x.length-16)).cut());
    }
    @Test void measuresInternalGapsOnlyAndDoesNotCountSilenceOrTheNextSecond(){
        var pcm=new short[320*260];
        assertNull(Signal.of(pcm).maxGapMs());
        for(int j=20;j<75;j++)frame(pcm,j);
        var first=Signal.of(pcm);
        assertEquals(1000,first.firstSecondActiveMs());
        assertNull(first.gapAtMs());assertEquals(0,first.maxGapMs());
        for(int j:List.of(120,121,153,154,155))frame(pcm,j);
        var both=Signal.of(pcm);
        assertEquals(1500,both.gapAtMs());assertEquals(1560,both.maxGapMs());
        assertEquals(2080,both.tailMs());assertEquals(1160,both.activeMs());
    }
    @Test void rejectCrossedTracksAndBatchIds(){
        var tracks=new RecordedTracks(new short[]{1,0,3},new short[3],new short[]{1});
        assertThrows(Problem.class,tracks::checkPadding);
        assertThrows(Problem.class,()->AnswerSources.validate(List.of("id","id"),24));
        assertThrows(Problem.class,()->AnswerSources.validate(Arrays.asList((String)null),24));
        assertThrows(Problem.class,()->AnswerSources.validate(List.of("x","y"),1));
    }
    @Test void noDirectAnswerWithoutBothChecksOrExactRevision(){
        var partial=new AnswerEngine.Advice("v","PARTIAL","PARTIAL","待核对补充条件",30,"MISSING");
        assertEquals(partial,AnswerEngine.validate(partial,"v"));
        for(String topic:List.of("OTHER","UNCLEAR","SKIPPED"))
            assertThrows(Problem.class,()->AnswerEngine.validate(
                    new AnswerEngine.Advice("v","PARTIAL","PARTIAL","待复听",20,topic),"v"));
        var a=new AnswerEngine.Advice("v","DIRECT","VALUE","信息",200,"SAME");
        assertEquals(a,AnswerEngine.validate(a,"v"));
        assertThrows(Problem.class,()->AnswerEngine.validate(a,"v2"));
        for(String topic:List.of("OTHER","SKIPPED","UNCLEAR","COMMAND")){
            var bad=new AnswerEngine.Advice("v","DIRECT","VALUE","信息",50,topic);
            assertThrows(Problem.class,()->AnswerEngine.validate(bad,"v"));
        }
        var bad=new AnswerEngine.Advice("v","DIRECT","MISMATCH","信息",50,"SAME");
        assertThrows(Problem.class,()->AnswerEngine.validate(bad,"v"));
    }
}
