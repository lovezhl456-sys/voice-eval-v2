package cn.voicelab.evaluation;

import cn.voicelab.control.Timeline;
import cn.voicelab.library.Sample;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ReplyCaptureTest {
    private final Timeline log=new Timeline();
    private Sample sample(String action,boolean requireReply,boolean capture){
        String rule="""
           {"labelEvent":{"v":1,"action":"%s","start":800,"end":1000,"requireReply":%b,"captureReply":%b}}
           """.formatted(action,requireReply,capture);
        return new Sample("x","延长","SINGLE","test",new Sample.Spec(List.of("h"),"","",0,2000,"pcm",rule),"USER",null);
    }
    private static final short[] VOICE=new short[320];
    static{Arrays.fill(VOICE,(short)2200);}
    @Test void oldCasesAreNotExtendedOrBlockedByBusyState(){
        for(var s:List.of(sample("REPLY",false,false),sample("WAIT",false,true),sample("STOP",false,true),
                sample("CONTINUE",false,true),sample("ASR",false,true))){
            assertFalse(ReplyCapture.enabled(s));
            var m=new Measurements(s,log,TurnTiming.VERSION);
            assertFalse(m.finishCapture(m.observationEnd()-20,()->fail("原观察窗内无需读取会话")));
            assertTrue(m.finishCapture(m.observationEnd(),()->fail("旧口径不能改变")));
        }
        assertFalse(log.events().stream().anyMatch(e->e.type().startsWith("label.capture.")));
    }
    @Test void absentFirstVoiceDoesNotExtendTheAnswerDeadline(){
        var m=new Measurements(sample("REPLY",false,true),log);
        assertFalse(m.finishCapture(7480,()->false));
        assertTrue(m.finishCapture(7500,()->true));
        assertEquals("SILENT",m.result(7520,0,"").verdict());
        assertTrue(log.events().stream().anyMatch(e->e.type().equals("label.capture.SILENT")));
    }
    @Test void waitsForEndOfPlaybackAndQuietWithoutChangingFirstVoice(){
        var m=new Measurements(sample("REPLY",false,true),log);
        m.output(VOICE,1800);m.output(VOICE,7480);
        assertFalse(m.finishCapture(7500,()->false));
        assertFalse(m.finishCapture(8680,()->true));
        assertFalse(m.finishCapture(8660,()->false));
        m.output(VOICE,9700);
        assertTrue(m.finishCapture(10900,()->false));
        var result=m.result(10920,0,"");
        assertEquals(1000,result.firstMs());assertEquals("TIMELY",result.verdict());
        assertTrue(result.events().stream().anyMatch(e->e.type().equals("label.capture.SETTLED")));
    }
    @Test void longResponseIsBoundedAndLateIsStillLate(){
        var m=new Measurements(sample("REPLY",false,true),log);
        m.output(VOICE,3820);m.output(VOICE,21960);
        assertFalse(m.finishCapture(21960,()->true));
        assertTrue(m.finishCapture(21980,()->true));
        var result=m.result(22000,0,"");
        assertEquals(3020,result.firstMs());assertEquals("LATE",result.verdict());
        assertTrue(result.events().stream().anyMatch(e->e.type().equals("label.capture.LIMIT")));
    }
    private Measurements buffered(){
        String rule="""
           {"labelEvent":{"v":1,"action":"REPLY","start":800,"end":800,"captureReply":true,"finishPending":true}}
           """;
        var spec=new Sample.Spec(List.of("h"),"","",0,2000,"pcm",rule);
        return new Measurements(new Sample("x","待播","SINGLE","t",spec,"USER",null),log);
    }
    @Test void pendingAudioSurvivesButCannotUndoOriginalSilence(){
        var m=buffered();
        assertFalse(m.finishCapture(7500,()->true));
        assertFalse(m.finishCapture(7520,()->true));
        m.output(VOICE,7540);
        assertFalse(m.finishCapture(7540,()->true));
        assertTrue(m.finishCapture(8740,()->false));
        var result=m.result(8760,0,"");
        assertEquals("SILENT",result.verdict());
        assertNull(result.firstMs());
        assertEquals(1,log.events().stream().filter(e->e.type().equals("label.buffering")).count());
        assertTrue(log.events().stream().anyMatch(e->e.type().equals("output.first")&&e.ms()==7540));
    }
    @Test void cancelledOrStuckBufferCannotHoldCall(){
        var m=buffered();
        assertFalse(m.finishCapture(7500,()->true));
        assertTrue(m.finishCapture(7700,()->false));
        assertEquals(ReplyCapture.End.LIMIT,ReplyCapture.end(21980,2000,-1,true,true));
        assertEquals(ReplyCapture.End.SILENT,ReplyCapture.end(7500,2000,-1,false,true));
        assertEquals(ReplyCapture.End.SILENT,ReplyCapture.end(7500,2000,-1,true,false));
    }
    @Test void waitingForContinuationKeepsOriginalTimingWindow(){
        var sample=sample("WAIT",true,true);
        assertTrue(ReplyCapture.enabled(sample));
        var m=new Measurements(sample,log,TurnTiming.VERSION);
        for(int at=1020;at<1540;at+=20)m.input(VOICE,0,at);
        for(int at=2220;at<3100;at+=20)m.output(VOICE,at);
        m.output(VOICE,7420);
        assertFalse(m.finishCapture(7500,()->false));
        var early=m.result(7520,0,"");
        m.output(VOICE,8240);
        assertTrue(m.finishCapture(9440,()->false));
        var extra=m.result(9460,0,"");
        assertEquals("TIMELY",early.verdict());
        assertEquals(early.firstMs(),extra.firstMs());assertEquals(early.verdict(),extra.verdict());
    }
}
