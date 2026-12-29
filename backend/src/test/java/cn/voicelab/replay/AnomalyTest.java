package cn.voicelab.replay;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.replay.compare.*;
import cn.voicelab.replay.engine.*;
import cn.voicelab.replay.model.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import static cn.voicelab.replay.Inputs.*;
import static cn.voicelab.replay.engine.VirtualReplay.run;
import static cn.voicelab.replay.model.Scene.*;
import static cn.voicelab.replay.model.Scene.Kind.*;
import static cn.voicelab.replay.model.Scene.Phase.*;
import static org.junit.jupiter.api.Assertions.*;

/** 常量输入的参考轨逐段直接填入。取整按每个包的 2/3 独立计算。 */
class AnomalyTest {
    private Trial verify(String label,Scene scene,int enqueued,int written,int cleared,int pending)throws Exception{
        Trial result=run(scene);
        var d=result.detail();var total=d.snapshot().total();
        save(label,d);
        assertEquals("",d.failure(),label);
        assertEquals(List.of(),d.checks(),label);
        assertEquals(enqueued,total.enqueued(),label);
        assertEquals(written,total.written(),label);
        assertEquals(cleared,total.cleared(),label);
        assertEquals(pending,total.pending(),label);
        assertEquals(0,total.inFlight(),label);
        assertEquals(scene.frames()*320-written,d.snapshot().padding(),label);
        return result;
    }
    static void save(String name,Object d)throws Exception{
        var folder=Files.createDirectories(Path.of("target","replay-evidence"));
        Files.writeString(folder.resolve(name+".json"),Json.write(d));
    }
    private static void constant(short[] track,int start,int end,int expected){
        for(int i=start;i<end;i++)assertEquals(expected,track[i],"样点 "+i);
    }
    @Test void F01_segmentRoundingAndTail()throws Exception{
        var base=scene(Protocol.STREAM,3,act(1,0,BEFORE,START,1),pcm(2,0,1,960,1295),act(3,1,BEFORE,DONE,1));
        for(int cut:new int[]{0,480,479,240}){
            var s=cut==0?base:alter(base,fault(Effect.SPLIT,1,1,cut));
            int count=cut*2/3+(960-cut)*2/3;
            var track=verify("F01-"+cut,s,count,count,0,0);
            assertEquals(960,track.detail().snapshot().sourceSamples());
            constant(track.assistant(),0,count,1295);
            constant(track.assistant(),count,960,0);
        }
        var merged=alter(base,fault(Effect.SPLIT,1,1,479),new Fault(2,Effect.MERGE,1,1,1,0,2,BEFORE,0,100));
        verify("F01-merge",merged,640,640,0,0);
        var tail=alter(base,fault(Effect.TRIM,1,1,633));
        var result=verify("F01-tail327",tail,218,218,0,0);
        constant(result.assistant(),218,960,0);
        var wave=new Event(2,0,BEFORE,AUDIO,1,1,List.of(new Signal(173,2922,731,0),new Signal(327,-2802,511,3)),false,false);
        var input=scene(Protocol.STREAM,2,act(1,0,BEFORE,START,1),wave);
        var parts=alter(input,new Fault(1,Effect.SPLIT,1,1,1,0,1,BEFORE,252,100));
        assertArrayEquals(run(input).assistant(),verify("F01-sine",parts,333,333,0,0).assistant());
    }
    @Test void F02_silenceIsNotPadding()throws Exception{
        var base=scene(Protocol.FISH,1,act(1,0,BEFORE,START,3),pcm(2,0,3,240,0));
        var silence=verify("F02-silence",base,160,160,0,0);
        var empty=verify("F02-empty",scene(Protocol.FISH,1,act(1,0,BEFORE,START,3)),0,0,0,0);
        assertArrayEquals(empty.assistant(),silence.assistant());
        assertEquals(160,silence.detail().summary().padding());
        assertEquals(320,empty.detail().summary().padding());
        assertNull(silence.detail().summary().firstVoice());
        var source=scene(Protocol.FISH,3,act(1,0,BEFORE,START,1),pcm(2,1,1,480,2012));
        assertEquals(320,verify("F02-mute",alter(source,fault(Effect.SILENCE,1,1,0)),320,320,0,0).detail().snapshot().total().written());
        verify("F02-empty-packet",alter(source,fault(Effect.EMPTY,1,1,0)),0,0,0,0);
    }
    private static Scene spread(){
        return scene(Protocol.FISH,12,act(1,0,BEFORE,START,1),pcm(2,1,1,480,1450),pcm(3,2,1,480,1700),
                pcm(4,3,1,480,1820),act(5,9,BEFORE,DONE,1));
    }
    @Test void F03_oneDelayedAndSeededJitter()throws Exception{
        var s=alter(spread(),fault(Effect.DELAY,2,2,4));
        var result=verify("F03-delayed",s,960,960,0,0);
        var summary=result.detail().summary();
        assertEquals(1,summary.firstPacket());assertEquals(2,summary.firstEmpty());assertEquals(3,summary.resumed());
        constant(result.assistant(),0,320,0);constant(result.assistant(),640,960,0);
        constant(result.assistant(),1920,2240,1700);
        var combined=alter(spread(),new Fault(1,Effect.JITTER,1,0,0,0,10,BEFORE,2,100),
                new Fault(2,Effect.BURST,1,2,3,3,10,BEFORE,0,100));
        var known=verify("F03-fixed",combined,960,960,0,0);
        for(int i=0;i<16;i++)assertEquals(known.detail().summary(),run(combined).detail().summary());
        var pause=alter(spread(),new Fault(1,Effect.PAUSE,1,0,0,1,8,BEFORE,3,100));
        assertEquals(4,verify("F03-pause",pause,960,960,0,0).detail().summary().firstWrite());
    }
    @Test void F04_dropDuplicateSwap()throws Exception{
        var s=spread();var base=run(s);
        for(var effect:List.of(Effect.DROP,Effect.DUPLICATE,Effect.SWAP)){
            var v=alter(s,fault(effect,1,effect==Effect.SWAP?2:1,0));
            int n=320*(effect==Effect.DROP?2:effect==Effect.DUPLICATE?4:3);
            var changed=verify("F04-"+effect,v,n,n,0,0);
            var d=TrialDiff.between(s,base,"a",v,changed,"a");
            assertEquals("VARIANT",d.relation());assertFalse(d.comparable());
            assertNotNull(d.input());assertNotNull(d.pcm());
            assertEquals(effect==Effect.DUPLICATE?640:320,d.pcm().sample());
            assertEquals(base.detail().summary(),run(s).detail().summary());
            save("F04-"+effect+"-diff",d);
        }
    }
    @Test void F05_ownershipAndLateEvents()throws Exception{
        var repeated=scene(Protocol.FISH,3,act(1,0,BEFORE,START,1),pcm(2,0,1,960,1234),act(3,0,BEFORE,CANCEL,1),
                act(4,0,BEFORE,START,2),pcm(5,0,2,240,1900),act(6,0,BEFORE,CANCEL,1),pcm(7,0,1,480,1300),
                act(8,0,BEFORE,DONE,2),pcm(9,1,2,240,1601),pcm(10,1,0,240,1602),pcm(11,2,6,240,1603));
        var result=verify("F05-late",repeated,1280,640,640,0);
        var snap=result.detail().snapshot();
        assertEquals(1,snap.filteredPackets());assertEquals(1,snap.removals().size());
        assertEquals(320,snap.unassigned().written());
        assertNull(snap.replies().getLast().turn());
        assertEquals(160,snap.replies().get(1).samples().written());
        constant(result.assistant(),0,160,1900);
        constant(result.assistant(),320,480,1601);constant(result.assistant(),480,640,1602);
        var mixed=scene(Protocol.FISH,4,act(1,0,BEFORE,START,1),pcm(2,0,1,240,1555),act(3,0,BEFORE,DONE,1),
                act(4,0,BEFORE,START,2),pcm(5,1,2,240,-1999),act(6,1,BEFORE,DONE,2));
        var shifted=alter(mixed,new Fault(1,Effect.MIX,2,2,2,0,2,BEFORE,1,100));
        var row=verify("F05-mixed",shifted,320,320,0,0);
        assertEquals(List.of(new Trial.Share(1,160),new Trial.Share(2,160)),
                row.detail().steps().stream().filter(e->e.action().equals("TAKE")).findFirst().orElseThrow().shares());
        constant(row.assistant(),0,160,1555);constant(row.assistant(),160,320,-1999);
        var replaced=scene(Protocol.STREAM,2,act(1,0,BEFORE,START,1),pcm(2,0,1,480,1712),act(3,0,BEFORE,REPLACE,1),
                act(4,0,BEFORE,START,2),pcm(5,0,2,240,1830),act(6,1,BEFORE,DONE,2));
        verify("F05-replace",replaced,480,160,320,0);
        var turn=scene(Protocol.FISH,3,act(1,0,BEFORE,START,1),pcm(2,0,1,240,1000),act(3,0,BEFORE,DONE,1),
            new Event(4,1,BEFORE,TURN,0,2,List.of(),false,false),new Event(5,1,BEFORE,START,2,2,List.of(),false,false),
            new Event(6,1,BEFORE,AUDIO,2,2,List.of(new Signal(240,1100,0,0)),false,false));
        var res=verify("F05-turn",turn,320,320,0,0);
        assertEquals(2,res.detail().snapshot().replies().get(1).turn());
    }
    @Test void F06_orderBarrierAndIsolation()throws Exception{
        var source=scene(Protocol.FISH,1,act(1,0,BEFORE,START,1),pcm(2,0,1,960,1200),
                act(3,0,AFTER,CANCEL,1),pcm(4,1,1,480,1700),act(5,1,BEFORE,DONE,1));
        var first=verify("F06-after-stop",source,640,320,0,320);
        assertEquals(List.of(3,4,5),first.detail().ignored());
        var in=scene(Protocol.FISH,1,act(1,0,BEFORE,START,1),pcm(2,0,1,960,1200),act(3,0,IN_FLIGHT,CANCEL,1));
        var second=verify("F06-inflight",in,640,320,320,0);
        for(int i=0;i<=second.detail().steps().size();i++){
            var cursor=Checkpoints.at(second.detail(),i);
            assertEquals(i,cursor.position());
            if(i>0)assertEquals(second.detail().steps().get(i-1),cursor.current());
        }
        try(var pool=Executors.newFixedThreadPool(5)){
            List<Future<Trial.Summary>> work=new ArrayList<>();
            for(int i=0;i<60;i++){
                Scene input=i%2==0?source:in;
                work.add(pool.submit(()->run(input).detail().summary()));
            }
            for(int i=0;i<work.size();i++)assertEquals((i%2==0?first:second).detail().summary(),work.get(i).get());
        }
        var count=new AtomicInteger();
        assertThrows(CancellationException.class,()->run(spread(),()->count.incrementAndGet()>=4,128));
    }
}
