package cn.voicelab.evaluation;

import cn.voicelab.control.Timeline;
import cn.voicelab.library.Sample;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class LabelWindowTest {
    private final Timeline log=new Timeline();
    private static final short[] SOUND=new short[320];
    static{Arrays.fill(SOUND,(short)1800);}
    private Measurements window(String action,int half,int until,String expected){
        String rule="""
          {"labelEvent":{"v":1,"action":"%s","start":%d,"end":%d}}
          """.formatted(action,half,until);
        var spec=new Sample.Spec(List.of("x"),expected,"",0,2100,"pcm",rule);
        return new Measurements(new Sample("t","时序题","SINGLE","hash",spec,"USER",null),log);
    }
    private Observation finish(Measurements m){return m.result(m.observationEnd(),0,"");}
    @Test void waitCountsOnlySelectedWindowAndDoesNotInventALatency(){
        var m=window("WAIT",700,900,"");
        m.output(SOUND,240);m.output(SOUND,900);
        var ok=finish(m);
        assertEquals("TIMELY",ok.verdict());assertNull(ok.firstMs());assertNull(ok.matched());assertTrue(ok.timings().isEmpty());
        m.output(SOUND,720);assertEquals("EARLY",finish(m).verdict());
        assertEquals("ERROR",m.result(2100,0,"").verdict());
    }
    @Test void speechCarriedAcrossStartNeedsReview(){
        var m=window("WAIT",800,1200,"");
        m.output(SOUND,780);m.output(SOUND,800);
        assertEquals("REVIEW",finish(m).verdict());
    }
    @Test void answerUsesReviewedTimeAndContentEvenWithLateInput(){
        var m=window("REPLY",700,700,"一二三");
        m.input(SOUND,0,900);m.output(SOUND,780);
        assertEquals(80,finish(m).firstMs());assertEquals("REVIEW",finish(m).verdict());
        log.add("answer","一二三");assertEquals("PASS",finish(m).verdict());
        log.add("answer","无");assertEquals("WRONG",finish(m).verdict());
    }
    @Test void repliesSeparateSilenceEarlyAndLate(){
        var m=window("REPLY",650,650,"");assertEquals("SILENT",finish(m).verdict());
        m.output(SOUND,600);assertEquals("EARLY",finish(m).verdict());
        m=window("REPLY",650,650,"");m.output(SOUND,3800);assertEquals("LATE",finish(m).verdict());
    }
    @Test void bargeNeedsActualPlaybackEvidence(){
        var m=window("STOP",1100,1450,"");
        m.output(SOUND,1020);assertEquals("NO_OVERLAP",finish(m).verdict());
        m.output(SOUND,1080);m.output(SOUND,1120);
        assertEquals("REVIEW",finish(m).verdict());
        log.record(new Timeline.Event(1160,"play.clear",""));
        assertEquals("TIMELY",finish(m).verdict());assertEquals(40,finish(m).stopMs());
        m.output(SOUND,2020);assertEquals("MISSED",finish(m).verdict());
    }
    @Test void backchannelCanOnlyBeScoredIfPreviousReplyWasPlaying(){
        var m=window("CONTINUE",1100,1450,"");
        assertEquals("NO_OVERLAP",finish(m).verdict());
        m.output(SOUND,1080);m.output(SOUND,1500);assertEquals("TIMELY",finish(m).verdict());
        log.record(new Timeline.Event(1130,"play.clear",""));assertEquals("MISSTOP",finish(m).verdict());
    }
}
