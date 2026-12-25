package cn.voicelab.systems;

import cn.voicelab.common.Problem;
import cn.voicelab.systems.LocalRecognition.Span;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class LocalRecognitionTest {
    @Test void exactZeroGapsKeepAllNonzeroSamplesAndBothMargins(){
        var clip=new short[16*4000];
        clip[16*800-1]=-1;
        clip[16*2000]=1;
        var windows=List.of(new Span(0,1040),new Span(1760,2241));
        LocalRecognition.checkWindows(clip,windows);
        clip[16*1300]=-1;
        assertThrows(Problem.class,()->LocalRecognition.checkWindows(clip,windows));
        clip[16*1300]=0;
        clip[16*1800]=1;
        assertThrows(Problem.class,()->LocalRecognition.checkWindows(clip,windows));
        assertThrows(Problem.class,()->LocalRecognition.checkWindows(clip,List.of()));
        assertThrows(Problem.class,()->LocalRecognition.checkWindows(clip,List.of(new Span(961,4000))));
        LocalRecognition.checkWindows(clip,List.of(new Span(0,4000)));
    }
    @Test void shortQuietAndOutOfOrderWindowsAreRejected(){
        var clip=new short[16*4000];
        LocalRecognition.checkWindows(clip,List.of());
        LocalRecognition.checkWindows(clip,List.of(new Span(960,3040)));
        for(var pair:List.of(List.of(new Span(0,500),new Span(1219,4000)),
                List.of(new Span(0,1200),new Span(1199,4000)),
                List.of(new Span(-1,50)),List.of(new Span(0,4001)),List.of(new Span(959,4000)),
                List.of(new Span(1500,1500)),List.of(new Span(0,3041)))){
            assertThrows(Problem.class,()->LocalRecognition.checkWindows(clip,pair));
        }
    }
}
