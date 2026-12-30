package cn.voicelab.evaluation.fixed;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.*;
import cn.voicelab.library.probe.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class FixedPlaybackTest {
    private static ProbeClips.Material material(String id,int length){
        short[] pcm=new short[length];
        Arrays.fill(pcm,(short)440);
        int n=(pcm.length+319)/320;
        return new ProbeClips.Material(new ProbeClips.Clip(id,"片段",id,"测试","",Json.hash(Audio.raw(pcm)),length,n,n*320-length,"v1"),pcm);
    }
    private static FrameTable.Compiled sample(){
        var draft=new FrameTable.Draft(null,0,"时间表",List.of(new FrameTable.Step(5000,"a","a"),
          new FrameTable.Step(3600,"b","b"),new FrameTable.Step(4400,"c","c")),1760,"起声");
        return FrameTable.compile(draft,id->material(id,320*Map.of("a",140,"b",138,"c",84).get(id)));
    }
    @Test void immutableSourceAndObservedPrefix(){
        var compiled=sample();
        var m=compiled.manifest();
        assertEquals(List.of(250,570,928),m.segments().stream().filter(s->s.type().equals("PLAY")).map(FrameTable.Segment::from).toList());
        assertEquals(1100,m.frames());assertEquals(704000,compiled.pcm().length);
        var pcm=Audio.unpack(compiled.pcm());
        var remote=new short[pcm.length];
        Arrays.fill(remote,480*320,611*320,(short)520);
        Arrays.fill(remote,580*320,584*320,(short)0);
        var observed=Observations.measure(m,pcm,remote,new long[1100],new long[1100],true);
        assertEquals(820,observed.overlapMs());assertEquals(740,observed.bothMs());assertEquals(11400,observed.firstBothMs());
        var early=Observations.measure(m,pcm,remote,new long[395],new long[395],false);
        assertEquals(395,early.steps().stream().mapToInt(Observations.Step::sent).sum());
        assertEquals(2,early.steps().stream().filter(s->s.type().equals("PLAY")&&s.evidence().equals("NOT_SENT")).count());
        assertNull(early.firstBothMs());
        long[] missing=new long[395];Arrays.fill(missing,-1);
        assertNull(Observations.measure(m,pcm,new short[0],missing,new long[395],false).bothMs());
    }
    @Test void noImplicitTrimOrRounding(){
        for(int ms:List.of(101,-20,1))assertThrows(Problem.class,()->FrameTable.silence(ms,"停顿"));
        assertEquals(0,FrameTable.silence(0,"停顿"));
        assertEquals(1,FrameTable.silence(20,"停顿"));
        var f=new FrameTable.Draft(null,0,"补零",List.of(new FrameTable.Step(0,"a","a")),20,"");
        var c=FrameTable.compile(f,key->material(key,321));
        assertEquals(3,c.manifest().frames());
        var pcm=Audio.unpack(c.pcm());
        assertEquals(440,pcm[320]);assertEquals(0,pcm[321]);
        assertThrows(Problem.class,()->FrameTable.compile(f,key->material("b",321)));
    }
    @Test void neverResendBacklog(){
        assertFalse(FixedPlayback.overLimit(21980900,1099,20));
        assertTrue(FixedPlayback.overLimit(22000000,1099,20));
        assertTrue(FixedPlayback.overLimit(7900000,200,20));
    }
}
