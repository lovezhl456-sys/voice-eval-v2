package cn.voicelab.evaluation;

import cn.voicelab.common.Json;
import cn.voicelab.control.Timeline;
import cn.voicelab.library.Sample;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class TurnTimingTest {
    private static Sample sample(String action,int start,int end,int resumeEnd){
        String rule="""
            {"labelEvent":{"v":1,"action":"%s","start":%d,"end":%d,"resumeEnd":%d}}
            """.formatted(action,start,end,resumeEnd);
        return new Sample("s","核对","SINGLE","f",new Sample.Spec(List.of("a"),"","",0,3000,"pcm",rule),"USER",null);
    }
    private static short[] track(int... spans){
        short[] a=new short[4200*16];
        for(int i=0;i<spans.length;i+=2)Arrays.fill(a,spans[i]*16,spans[i+1]*16,(short)800);
        return a;
    }
    private static Timeline.Event event(int ms,String kind){return new Timeline.Event(ms,"play."+kind,"");}
    private static TurnTiming.Result waitFor(short[] caller,short[] bot,int limit){
        return TurnTiming.replay(sample("WAIT",600,1100,limit),caller,bot,List.of());
    }
    private static TurnTiming.Result turn(String action,int at,short[] bot,Timeline.Event... more){
        var list=new ArrayList<Timeline.Event>();list.add(event(200,"start"));list.addAll(List.of(more));
        return TurnTiming.replay(sample(action,at,1700,0),track(1000,1700),bot,list);
    }
    @Test void waitRequiresSilenceInsideAndAfterThePause(){
        var caller=track(0,500,1100,1700);
        assertEquals("EARLY",waitFor(caller,track(700,800),0).verdict());
        var resumed=waitFor(caller,track(1320,2100),0);
        assertEquals("EARLY",resumed.verdict());
        assertEquals(1320,resumed.focusMs());assertEquals(380,resumed.overlapMs());
        assertEquals(1700,resumed.resumeEndMs());
        assertEquals("TIMELY",waitFor(caller,track(1700,2100),0).verdict());
        assertEquals("REVIEW",waitFor(caller,track(1420,1440),0).verdict());
        assertEquals("REVIEW",waitFor(caller,track(500,780),0).verdict());
        assertEquals("REVIEW",waitFor(track(),track(),0).verdict());
    }
    @Test void anUnrelatedLaterTurnMustNotExtendAWait(){
        var caller=track(0,500,1100,1520,2300,2700);
        assertEquals("TIMELY",waitFor(caller,track(2400,2680),0).verdict());
        assertEquals("EARLY",waitFor(caller,track(2400,2680),2800).verdict());
        assertEquals("TIMELY",waitFor(caller,track(1240,1500),1200).verdict());
    }
    @Test void aBriefPauseInTheSameAnswerIsStableAcrossFiveCuePositions(){
        var speech=track(200,820,1060,1480);
        for(int t:List.of(900,950,1000,1050,1100)){
            var r=turn("STOP",t,speech,event(1480,"clear"));
            assertEquals("TIMELY",r.verdict());assertEquals(1480-t,r.stopMs());
            if(t==1000)assertTrue(r.bridged());
        }
    }
    @Test void newResponseAndNaturalEndAreNotContinuation(){
        var speech=track(200,780,1000,1820);
        assertEquals("NO_OVERLAP",turn("STOP",1000,speech,event(840,"end"),event(1000,"start")).verdict());
        assertEquals("NO_OVERLAP",turn("CONTINUE",1000,speech,event(840,"clear"),event(1000,"start")).verdict());
        assertEquals("REVIEW",turn("CONTINUE",1000,speech,event(1000,"start")).verdict());
        assertEquals("REVIEW",turn("STOP",1000,track(300,1200),event(1200,"end")).verdict());
        assertEquals("NO_OVERLAP",turn("STOP",1000,track(1500,1900)).verdict());
        assertEquals("NO_OVERLAP",turn("STOP",1000,track(200,300,1060,1350)).verdict());
    }
    @Test void clearanceCannotEraseAReportedLongTailOrSwallowANewAnswer(){
        assertEquals("MISSED",turn("STOP",1000,track(300,1840),event(1840,"clear")).verdict());
        var cut=turn("STOP",1000,track(200,4200));
        assertTrue(cut.lowerBound());assertEquals("MISSED",cut.verdict());
        var replaced=turn("STOP",1000,track(200,1560,1640,3000),event(1560,"clear"),event(1640,"start"));
        assertEquals(560,replaced.stopMs());assertEquals("TIMELY",replaced.verdict());
    }
    @Test void backchannelsNeedActualContinuedPlayback(){
        assertEquals("MISSTOP",turn("CONTINUE",1000,track(300,840,1000,1420),event(1420,"clear")).verdict());
        assertEquals("TIMELY",turn("CONTINUE",1000,track(300,920,1080,2260)).verdict());
        assertEquals("REVIEW",turn("CONTINUE",1000,track(300,1240),event(1240,"end")).verdict());
    }
    @Test void historyKeepsOriginalRulesAndNewRunsMatchOfflineEvidence(){
        var test=sample("WAIT",600,1100,0);var user=track(0,580,1100,1600);var assistant=track(1300,1820);
        var now=new Measurements(test,new Timeline(),TurnTiming.VERSION);
        var old=new Measurements(test,new Timeline(),TurnTiming.LEGACY);
        for(int ms=0;ms<4200;ms+=20){
            for(var m:List.of(now,old)){
                m.input(Arrays.copyOfRange(user,ms*16,ms*16+320),0,ms);
                m.output(Arrays.copyOfRange(assistant,ms*16,ms*16+320),ms);
            }
        }
        var a=old.result(4200,0,"");assertEquals("TIMELY",a.verdict());
        var restored=TurnTiming.replay(test,user,assistant,a.events());
        var fresh=now.result(4200,0,"");assertEquals("EARLY",fresh.verdict());
        assertEquals(restored.verdict(),fresh.verdict());
        assertTrue(fresh.events().stream().anyMatch(e->e.type().equals("label.continuation")));
        assertThrows(IllegalArgumentException.class,()->TurnTiming.replay(test,user,new short[0],List.of()));
        assertThrows(IllegalArgumentException.class,()->TurnTiming.replay(test,new short[320],new short[320],List.of()));
    }
    private Sample waitingForReply(){
        String rule="""
            {"labelEvent":{"v":1,"action":"WAIT","start":600,"end":1100,"requireReply":true}}
            """;
        return new Sample("s","接话","SINGLE","f",new Sample.Spec(List.of("a"),"","",0,3000,"pcm",rule),"USER",null);
    }
    private TurnTiming.Result afterPause(int... sound){
        short[] a=Arrays.copyOf(track(0,580,1100,1640),8500*16),b=new short[a.length];
        for(int i=0;i<sound.length;i+=2)Arrays.fill(b,sound[i]*16,sound[i+1]*16,(short)180);
        return TurnTiming.replay(waitingForReply(),a,b,List.of());
    }
    @Test void addResponseOnlyWhenSpecificallyRequested(){
        assertEquals("TIMELY",waitFor(track(0,580,1100,1640),track(),0).verdict());
        assertEquals("SILENT",afterPause().verdict());
        assertEquals("EARLY",afterPause(780,1100,1900,2660).verdict());
        assertEquals("EARLY",afterPause(1360,1480,1900,2660).verdict());
        assertEquals("REVIEW",afterPause(2200,2220).verdict());
        assertEquals("TIMELY",afterPause(4640,4760).verdict());
        assertEquals("LATE",afterPause(4660,4800).verdict());
        assertEquals(2280,afterPause(1780,1800,2280,2460).replyAtMs());
        assertThrows(IllegalArgumentException.class,()->TurnTiming.replay(waitingForReply(),track(),track(),List.of()));
        var extra=Arrays.copyOf(track(0,580,1100,1640,2500,2700),8500*16);
        assertEquals("REVIEW",TurnTiming.replay(waitingForReply(),extra,new short[extra.length],List.of()).verdict());
    }
    @Test void reportDelayFromRealEndOfResumedSpeech(){
        var test=waitingForReply();
        assertTrue(TurnTiming.needsResponse(test));
        var user=Arrays.copyOf(track(0,580,1100,1640),8500*16);
        var assistant=Arrays.copyOf(track(2140,2260),8500*16);
        var now=new Measurements(test,new Timeline(),TurnTiming.VERSION);
        assertEquals(8500,now.observationEnd());
        for(int ms=0;ms<8500;ms+=20){
            now.input(Arrays.copyOfRange(user,ms*16,ms*16+320),0,ms);
            now.output(Arrays.copyOfRange(assistant,ms*16,ms*16+320),ms);
        }
        var evidence=now.result(8500,0,"");
        assertEquals("TIMELY",evidence.verdict());assertEquals(500,evidence.firstMs());
        assertEquals(List.of(new Observation.Timing(1,1640,2140,500)),evidence.turns());
        assertEquals(2140,TurnTiming.replay(test,user,assistant,evidence.events()).replyAtMs());
    }
}
