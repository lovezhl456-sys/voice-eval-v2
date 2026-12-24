package cn.voicelab.evaluation;

import cn.voicelab.common.Json;
import cn.voicelab.control.Timeline;
import cn.voicelab.library.Sample;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class OriginalWindowTest {
    private static final short[] SOUND=new short[320];
    static {Arrays.fill(SOUND,(short)1500);}
    private final Timeline log=new Timeline();
    private Measurements make(String action,String ends,String cue,String holds){
        var w="""
            {"audio_window":{"duration_s":5.01,"tail_s":2,"action":"%s","ends":%s,"cue":%s,"holds":%s}}
            """.formatted(action,ends,cue,holds);
        String mode=action.equals("等待")?"HOLD":"SINGLE";
        var spec=new Sample.Spec(List.of("clip"),"","",0,5010,"pcm",w);
        return new Measurements(new Sample("id","模拟原声",mode,"fp",spec,"BENCH",null),log);
    }
    private void play(Measurements m,int begin,int end){
        log.record(new Timeline.Event(begin,"play.start","开始回答"));
        for(int ms=begin;ms<end;ms+=20)m.output(SOUND,ms);
    }

    @Test void twoQuestionsInOneRecording(){
        var m=make("插话","[1,4]","[3,4]","[]");
        play(m,1280,3380);play(m,4760,5100);
        var result=m.result(7020,0,"");
        assertEquals(List.of(280,760),result.turns().stream().map(Observation.Timing::waitMs).toList());
        assertEquals(380,result.stopMs());assertEquals("TIMELY",result.verdict());
        assertNull(result.matched());
        assertFalse(m.observedThrough(6980));assertTrue(m.observedThrough(7000));
    }
    @Test void aPausedReplyDoesNotAnswerTheFollowUp(){
        var m=make("插话","[1,4]","[3,4]","[]");
        play(m,1300,3120);m.output(SOUND,4400);
        var r=m.result(7020,0,"");assertNull(r.turns().get(1).waitMs());
        assertEquals("MISSED",r.verdict());
    }
    @Test void noOverlapMeansNoStopMeasurement(){
        var m=make("插话","[4]","[3,4]","[]");
        play(m,1020,2500);play(m,4180,4580);
        var r=m.result(7020,0,"");
        assertNull(r.stopMs());assertEquals("NO_OVERLAP",r.verdict());assertEquals(180,r.firstMs());
    }
    @Test void silenceOnlyAppliesToTheEntireWindow(){
        var m=make("等待","[]","null","[]");
        assertEquals("ERROR",m.result(5010,0,"").verdict());
        assertEquals("PASS",m.result(7020,0,"").verdict());
        m.output(SOUND,6940);
        var r=m.result(7020,0,"");
        assertNull(r.firstMs());assertEquals("EARLY",r.verdict());
    }
    @Test void detectPauseAndTruncation(){
        var m=make("句中停顿","[4]","null","[[1,2]]");
        play(m,1500,1540);play(m,4400,7020);
        var r=m.result(7020,0,"");
        assertEquals("EARLY",r.verdict());
        assertTrue(r.events().stream().anyMatch(e->e.type().equals("window.pause")));
        assertTrue(r.events().stream().anyMatch(e->e.type().equals("window.clipped")));
        assertEquals("ERROR",m.result(7020,0,"断线").verdict());
    }
    @Test void aBackchannelMayCancelTheOriginalAnswer(){
        var m=make("附和","[]","[3,3.5]","[]");
        play(m,1500,3280);
        log.record(new Timeline.Event(3280,"play.clear","取消"));
        var r=m.result(7020,0,"");
        assertEquals("MISSTOP",r.verdict());assertNull(r.firstMs());
    }
    @Test void oralChoiceDoesNotGradeAnUnspecifiedIntent(){
        var spec=new Sample.Spec(List.of("clip"),"","",0,500,"pcm","{}");
        var sample=new Sample("id","模拟选择","SINGLE","fp",spec,"BENCH",null);
        var rule=Json.parse("""
          {"rule":{"type":"tools","word":"三","index":3,"answer":"look_up","accepted":["第三项","选项三"]}}
          """);
        assertEquals(true,AnswerRule.check(sample,rule,"第三项。"));
        assertEquals(false,AnswerRule.check(sample,rule,"已办理。"));
        assertNull(AnswerRule.check(sample,rule,""));assertNull(AnswerRule.check(sample,Json.parse("{}"),"三"));
    }
}
