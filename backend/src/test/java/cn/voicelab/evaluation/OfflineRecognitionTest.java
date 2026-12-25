package cn.voicelab.evaluation;

import cn.voicelab.common.*;
import cn.voicelab.control.Timeline;
import cn.voicelab.library.Sample;
import cn.voicelab.systems.Target;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class OfflineRecognitionTest {
    private static Sample question(String action,String instruction,int end){
        var rule=Json.write(Map.of("labelEvent",Map.of("v",1,"action",action,"start",0,"end",end,"reference","确认")));
        return new Sample("t","本机识别","SINGLE","mark",new Sample.Spec(List.of("audio"),"",instruction,0,915,"pcm",rule),"USER",null);
    }
    @Test void allowOnlyOneApprovedClipOnDirectRoute(){
        var target=new Target("a","本机","abc","LOCAL_ASR",null,true);
        assertFalse(target.external());assertFalse(target.interactive());
        assertEquals(List.of("SINGLE"),target.modes());
        Playback.requireAsrInput(question("ASR","",915),"DIRECT");
        assertThrows(Problem.class,()->Playback.requireAsrInput(question("REPLY","",915),"DIRECT"));
        assertThrows(Problem.class,()->Playback.requireAsrInput(question("ASR","",915),"PHONE"));
        assertThrows(Problem.class,()->Playback.requireAsrInput(question("ASR","",800),"DIRECT"));
        assertThrows(Problem.class,()->Playback.requireAsrInput(question("ASR","包含答案",915),"DIRECT"));
    }
    @Test void offlineCompletionDoesNotLoosenRealtimeTiming(){
        var t=new Timeline();
        var sample=question("ASR","",915);
        var metrics=new Measurements(sample,t,TurnTiming.LEGACY,true);
        var live=new Measurements(sample,t,TurnTiming.LEGACY);
        assertEquals(915,metrics.observationEnd());
        assertEquals(6415,live.observationEnd());
        t.add("asr.partial","确认");
        assertEquals("REVIEW",metrics.result(915,0,"").verdict());
        t.add("asr.final","确认");
        assertEquals("ERROR",metrics.result(914,0,"").verdict());
        assertEquals("ERROR",live.result(915,0,"").verdict());
        var result=metrics.result(915,0,"");
        assertEquals("PASS",result.verdict());
        assertTrue(result.timings().isEmpty());
        assertEquals("确认",result.heard());
        assertEquals("",result.answer());
    }
}
