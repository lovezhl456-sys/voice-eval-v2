package cn.voicelab.replay;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.replay.compare.*;
import cn.voicelab.replay.engine.*;
import cn.voicelab.replay.loop.LoopTrial;
import cn.voicelab.replay.model.*;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static cn.voicelab.replay.Inputs.*;
import static cn.voicelab.replay.engine.VirtualReplay.run;
import static cn.voicelab.replay.model.Scene.*;
import static cn.voicelab.replay.model.Scene.Kind.*;
import static cn.voicelab.replay.model.Scene.Phase.*;
import static org.junit.jupiter.api.Assertions.*;

class RecoveryTest {
    private static void archive(String name,Trial trial)throws Exception{
        var directory=Files.createDirectories(Path.of("target","replay-evidence"));
        Files.writeString(directory.resolve(name+".json"),Json.write(trial.detail()));
    }
    @Test void F07_faultThenCleanSession()throws Exception{
        var cases=new LinkedHashMap<String,Scene>();
        cases.put("HANDSHAKE",scene(Protocol.STREAM,8,act(1,0,BEFORE,HANDSHAKE_FAIL,0)));
        cases.put("DISCONNECT",scene(Protocol.FISH,8,act(1,0,BEFORE,START,1),pcm(2,0,1,240,1533),act(3,4,BEFORE,DISCONNECT,0)));
        cases.put("MALFORMED",scene(Protocol.STREAM,8,act(1,0,BEFORE,START,1),act(2,3,BEFORE,BAD_AUDIO,1)));
        cases.put("NO_CLOSE",scene(Protocol.FISH,8,act(1,0,BEFORE,START,1),act(2,1,BEFORE,DONE,1),act(3,1,BEFORE,NO_CLOSE,0)));
        List<Event> packets=new ArrayList<>();
        packets.add(act(1,0,BEFORE,START,1));
        for(int i=0;i<37;i++)packets.add(pcm(2+i,0,1,24000,1281));
        cases.put("CAPACITY",scene(Protocol.STREAM,4,packets.toArray(Event[]::new)));
        for(var entry:cases.entrySet()){
            var failed=run(entry.getValue());
            archive("F07-"+entry.getKey(),failed);
            var d=failed.detail();
            assertEquals(entry.getKey(),d.failure(),entry.getKey());
            switch(entry.getKey()){
                case "HANDSHAKE" -> {assertNull(d.snapshot());assertNull(d.summary().total());assertNull(d.summary().padding());}
                case "DISCONNECT" -> {assertEquals(1280,failed.assistant().length);assertEquals(160,d.summary().total().written());}
                case "MALFORMED" -> {assertEquals(3,d.summary().frames());assertEquals(1,d.snapshot().invalidPackets());}
                case "NO_CLOSE" -> assertEquals(8,d.summary().frames());
                case "CAPACITY" -> {assertEquals(16000,d.snapshot().rejectedSamples());assertEquals(576000,d.snapshot().total().pending());}
            }
            var next=run(three(false));
            assertEquals(960,next.detail().summary().total().written());
            assertTrue(next.detail().checks().isEmpty());
        }
    }
    @Test void L04_recordOverflowAndLongRun()throws Exception{
        var longInput=scene(Protocol.STREAM,3000,act(1,0,BEFORE,START,1),pcm(2,0,1,24000,1654),act(3,1,BEFORE,DONE,1));
        var full=run(longInput);
        var limited=run(longInput,()->false,7);
        archive("L04-continuous",full);archive("F07-omitted",limited);
        assertEquals(6004,full.detail().steps().size());
        assertEquals(7,limited.detail().steps().size());
        var s=limited.detail().summary();
        assertEquals(8,s.omittedFrom());assertEquals(6004,s.omittedThrough());assertEquals(5997,s.omitted());
        assertEquals(16000,s.total().written());assertEquals(944000,s.padding());
        assertArrayEquals(full.assistant(),limited.assistant());
        assertEquals(full.detail().snapshot(),limited.detail().snapshot());
        assertFalse(TrialDiff.full(limited.detail()));
        assertThrows(Problem.class,()->VirtualReplay.received(longInput,limited.detail()));
        assertThrows(Problem.class,()->Checkpoints.at(limited.detail(),8));
        assertThrows(IllegalArgumentException.class,()->run(longInput,()->false,Journal.CAPACITY+1));
        List<Event> excess=new ArrayList<>();
        for(int n=1;n<=4097;n++)excess.add(pcm(n,0,2,123,1180));
        assertThrows(Problem.class,()->run(scene(Protocol.FISH,1,excess.toArray(Event[]::new))));
    }
    @Test void S02_normalizedSamplesAndBadVersions()throws Exception{
        var input=scene(Protocol.QUEUE,2,act(1,0,BEFORE,START,2),pcm(2,0,2,337,1334),act(3,1,BEFORE,DONE,2));
        var queue=run(input);archive("S02-queue",queue);
        assertEquals(337,queue.detail().summary().total().written());
        assertEquals(303,queue.detail().summary().padding());
        assertEquals("QUEUE",queue.detail().summary().scope());
        assertEquals(16000,queue.detail().snapshot().sourceRate());
        assertThrows(Problem.class,()->LoopTrial.run(input,()->false,Journal.CAPACITY));
        var json=Json.MAPPER.valueToTree(input);
        assertEquals(input,Scenes.parse(json));
        var file=(com.fasterxml.jackson.databind.node.ObjectNode)json;
        file.put("version",19);
        assertThrows(Problem.class,()->Scenes.parse(file));
        file.put("version",1).put("frames",2.5);
        assertThrows(Problem.class,()->Scenes.parse(file));
        file.put("frames",2).put("callback","blocked");
        assertThrows(Problem.class,()->Scenes.parse(file));
        file.remove(List.of("callback","events"));
        assertThrows(Problem.class,()->Scenes.parse(file));
    }
    @Test void L01_realFaultBoundaries()throws Exception{
        for(var p:List.of(Protocol.STREAM,Protocol.FISH)){
            for(var kind:List.of(HANDSHAKE_FAIL,DISCONNECT,BAD_AUDIO,NO_CLOSE)){
                if(p==Protocol.STREAM&&kind==NO_CLOSE)continue;
                var s=scene(p,20,act(1,2,BEFORE,START,1),pcm(2,2,1,480,1600),act(3,6,BEFORE,kind,1));
                var value=LoopTrial.run(s,()->false,Journal.CAPACITY);
                archive("F07-live-"+p+"-"+kind,value);
                var d=value.detail();
                System.out.println("实际协议 "+p+" "+kind+" "+d.failure()+" "+d.summary().frames()+" "+d.summary().gaps());
                assertEquals(switch(kind){case HANDSHAKE_FAIL->"HANDSHAKE";case BAD_AUDIO->"MALFORMED";
                    default->kind.name();},d.failure());
                assertFalse(TrialDiff.full(d));
                assertThrows(Problem.class,()->VirtualReplay.received(s,d));
                if(kind==HANDSHAKE_FAIL)assertNull(d.summary().total());
                if(kind==NO_CLOSE)assertEquals(Boolean.FALSE,d.transport().acknowledged());
            }
            var r=LoopTrial.run(scene(p,10,act(1,2,BEFORE,START,1),pcm(2,2,1,480,1672),act(3,3,BEFORE,DONE,1)),()->false,Journal.CAPACITY);
            archive("F07-recover-"+p,r);
            assertEquals("",r.detail().failure());assertEquals(320,r.detail().summary().total().written());
        }
    }
}
