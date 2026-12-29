package cn.voicelab.replay;

import cn.voicelab.common.Json;
import cn.voicelab.replay.engine.*;
import cn.voicelab.replay.loop.LoopTrial;
import cn.voicelab.replay.model.Scene;
import org.junit.jupiter.api.Test;
import java.util.*;
import java.nio.file.*;
import static cn.voicelab.replay.Inputs.*;
import static cn.voicelab.replay.model.Scene.*;
import static cn.voicelab.replay.model.Scene.Phase.*;
import static cn.voicelab.replay.model.Scene.Kind.*;
import static org.junit.jupiter.api.Assertions.*;

class LoopTrialTest {
    @Test void L01_L02_observedReplay()throws Exception{
        for(var protocol:List.of(Protocol.STREAM,Protocol.FISH)){
            boolean fish=protocol==Protocol.FISH;
            Scene scene=scene(protocol,26,act(1,4,BEFORE,START,1),
                    new Event(2,4,BEFORE,AUDIO,1,1,List.of(new Signal(240,0,0,0)),fish,false),
                    new Event(3,4,BEFORE,AUDIO,1,1,List.of(new Signal(480,-1600,0,0)),fish,fish),
                    act(4,5,BEFORE,DONE,1));
            var live=LoopTrial.run(scene,()->false,Journal.CAPACITY);
            var d=live.detail();var t=d.transport();
            Files.writeString(Path.of("target","media-"+protocol+".json"),Json.write(d));
            assertEquals("",d.failure());assertTrue(d.checks().isEmpty(),""+d.checks());
            assertEquals(26,t.received());assertEquals(26,t.written());assertEquals(0,t.gaps());assertTrue(t.terminal());
            if(fish)assertTrue(t.acknowledged());else assertNull(t.acknowledged());
            assertEquals(4,d.received().size());
            assertEquals(480,d.snapshot().total().written());assertEquals(26*320-480,d.snapshot().padding());
            assertTrue(d.received().stream().allMatch(item->item.elapsedUs()!=null));
            if(fish)assertTrue(d.received().get(2).fragments()>=2);
            var scene2=VirtualReplay.received(scene,d);
            var offline=VirtualReplay.run(scene2);
            assertArrayEquals(live.assistant(),offline.assistant());
            assertEquals(d.snapshot(),offline.detail().snapshot());
            assertEquals(d.summary().stepHash(),offline.detail().summary().stepHash());
            assertEquals(d.summary().resultHash(),offline.detail().summary().resultHash());
            assertEquals(d.summary().firstMs(),offline.detail().summary().firstMs());
        }
    }
}
