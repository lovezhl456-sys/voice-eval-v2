package cn.voicelab.replay;

import cn.voicelab.replay.compare.TrialDiff;
import cn.voicelab.replay.engine.*;
import cn.voicelab.replay.model.Scene;
import cn.voicelab.common.Json;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static cn.voicelab.replay.Inputs.*;
import static cn.voicelab.replay.engine.VirtualReplay.run;
import static cn.voicelab.replay.model.Scene.Phase.*;
import static org.junit.jupiter.api.Assertions.*;

class FrameOrderTest {
    @Test void D02_secondPacketBeforeFirstTake(){
        var a=three(false);var b=three(true);var x=run(a);var y=run(b);
        assertArrayEquals(x.assistant(),y.assistant());
        for(int i=0;i<960;i++)assertEquals(1400+100*(i/320),x.assistant()[i]);
        assertEquals(x.detail().snapshot(),y.detail().snapshot());
        assertEquals(320,x.detail().summary().peak());assertEquals(640,y.detail().summary().peak());
        assertEquals("2d30cf4cbabf87e117cc1bd78e7acf27da481220d5afe354ed64d5468acea70d",x.detail().summary().pcmHash());
        var diff=TrialDiff.between(a,x,"same",b,y,"same");
        assertNull(diff.result());assertNull(diff.pcm());assertEquals(0,diff.input().frame());
        assertTrue(diff.input().left().contains("20 ms"));assertTrue(diff.input().right().contains("0 ms"));
        assertEquals("0",diff.write().left());assertEquals("320",diff.write().right());assertEquals(0,diff.write().frame());
    }
    @Test void D03_sameTimestampDifferentPhase(){
        var a=cancelled(BEFORE);var b=cancelled(IN_FLIGHT);
        var x=run(a);var y=run(b);
        var diff=TrialDiff.between(a,x,"v",b,y,"v");
        assertEquals(0,diff.pcm().sample());
        assertArrayEquals(new short[320],x.assistant());for(short v:y.assistant())assertEquals(1400,v);
        assertEquals(0,x.detail().summary().total().written());assertEquals(320,x.detail().summary().padding());
        assertEquals(640,x.detail().summary().total().cleared());
        var after=y.detail().steps().stream().filter(s->s.action().equals("CANCEL")).findFirst().orElseThrow();
        assertEquals(320,after.balance().inFlight());assertEquals(0,after.balance().written());assertEquals(320,after.balance().cleared());
        assertEquals(320,y.detail().summary().total().written());assertEquals(0,y.detail().summary().padding());
        assertEquals(0,y.detail().summary().total().inFlight());assertEquals(0,diff.operation().frame());
    }
    @Test void D04_oneHundredShuffles()throws Exception{
        List<Scene> cases=List.of(three(false),three(true),cancelled(BEFORE),cancelled(IN_FLIGHT));
        var basis=cases.stream().map(VirtualReplay::run).toList();
        var order=new ArrayList<>(List.of(0,1,2,3));
        var records=new ArrayList<String>();
        var random=new Random(10704);
        for(int round=1;round<=100;round++){
            Collections.shuffle(order,random);
            for(int i:order){
                var scenario=cases.get(i);var x=run(scenario);var old=basis.get(i);
                assertEquals(old.detail().summary(),x.detail().summary());assertEquals(old.detail().steps(),x.detail().steps());
                assertTrue(x.detail().checks().isEmpty(),x.detail().checks().toString());
                assertArrayEquals(old.assistant(),x.assistant());
                var diff=TrialDiff.between(scenario,old,"a",scenario,x,"a");
                assertEquals("PASSED",diff.verdict());
                records.add(Json.write(Map.of("round",round,"input",i,"pcm",x.detail().summary().pcmHash(),
                        "process",x.detail().summary().stepHash(),"result",x.detail().summary().resultHash(),"differences",diff.frames())));
            }
        }
        Files.write(Path.of("target","media-repeat.jsonl"),records);
    }
}
