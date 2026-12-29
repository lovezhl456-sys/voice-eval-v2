package cn.voicelab.systems;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.common.Problem;
import java.util.Arrays;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static cn.voicelab.audio.PlayoutMeter.Removal.*;

class DownlinkBalanceTest {
    private final SyntheticDownlink q=new SyntheticDownlink();
    private static void balance(PlayoutMeter.Snapshot s,int in,int written,int cleared,int left,int pad){
        assertEquals(new PlayoutMeter.Balance(in,written,cleared,left,0),s.total());
        assertEquals(pad,s.padding());
    }
    private static short[] tone(int count,int value){
        var data=new short[count];Arrays.fill(data,(short)value);return data;
    }
    @Test void P01_alignedPacketsPreserveEverySample(){
        for(int[] sizes:new int[][]{{960},{480,480},{240,720}}){
            for(boolean constant:new boolean[]{true,false}){
                var line=new SyntheticDownlink();
                line.start("only");
                int base=0;
                for(int n:sizes){
                    int offset=base;
                    line.queue.audio(SyntheticDownlink.packet(n,i->constant?1500:1200+(offset+i)/3),"only",line.trace);
                    base+=n;
                }
                for(int frame=0;frame<2;frame++){
                    short[] pcm=line.record();
                    for(int i=0;i<320;i++)assertEquals(constant?1500:1200+frame*160+i/2,pcm[i]);
                }
                var s=line.stop();
                balance(s,640,640,0,0,0);assertEquals(960,s.sourceSamples());
            }
        }
    }
    @Test void P02_perPacketFloorIsNotQueueLoss(){
        q.send(479,1500);q.send(481,1500);
        assertArrayEquals(tone(320,1500),q.record());
        assertArrayEquals(Arrays.copyOf(tone(319,1500),320),q.record());
        var s=q.stop();
        assertEquals(960,s.sourceSamples());balance(s,639,639,0,0,1);
        var whole=new SyntheticDownlink();
        whole.send(960,1500);whole.record();whole.record();
        balance(whole.stop(),640,640,0,0,0);
    }
    @Test void P03_oneSampleIsReceivedButConvertsToZero(){
        q.send(1,1500);q.record();
        var s=q.stop();balance(s,0,0,0,0,320);assertEquals(1,s.sourceSamples());assertEquals(1,s.packets());
    }
    @Test void P04_halfFrame(){
        q.send(240,1500);assertArrayEquals(Arrays.copyOf(tone(160,1500),320),q.record());
        balance(q.stop(),160,160,0,0,160);
    }
    @Test void P05_realSilence(){
        q.send(240,0);assertArrayEquals(new short[320],q.record());
        balance(q.stop(),160,160,0,0,160);
    }
    @Test void P06_emptyQueue(){
        assertArrayEquals(new short[320],q.record());balance(q.stop(),0,0,0,0,320);
    }
    @Test void P07_fragmentsKeepOrder(){
        q.start("only");q.send(240,1500);q.send(240,-1500);
        short[] expected=tone(320,1500);Arrays.fill(expected,160,320,(short)-1500);
        assertArrayEquals(expected,q.record());balance(q.stop(),320,320,0,0,0);
    }
    @Test void P08_badPayloadDoesNotEraseQueue(){
        q.send(240,1500);q.send(0,1500);
        assertThrows(IllegalArgumentException.class,()->q.queue.audio("%","a"));
        assertThrows(Problem.class,()->q.queue.audio("AQ==","a"));
        var s=q.stop();balance(s,160,0,0,160,0);assertEquals(2,s.invalidPackets());assertEquals(240,s.sourceSamples());
    }
    @Test void P09_rejectedAtCapacity(){
        for(int n=0;n<36;n++)q.send(24000,1500);
        assertThrows(Problem.class,()->q.send(3,1500));
        var s=q.stop();balance(s,576000,0,0,576000,0);
        assertEquals(864003,s.sourceSamples());assertEquals(2,s.rejectedSamples());
    }
    @Test void P10_nonEmptyStart(){
        q.send(720,1500);q.record();
        var prefix=new SyntheticDownlink();prefix.send(720,1500);prefix.record();
        balance(prefix.stop(),480,320,0,160,0);
        q.send(480,-1500);var frame=q.record();
        assertEquals(1500,frame[159]);assertEquals(-1500,frame[160]);balance(q.stop(),800,640,0,160,0);
    }
    @Test void P11_burstAndPacedHaveSameFinalBalance(){
        var other=new SyntheticDownlink();
        q.send(480,1500);q.send(480,-1500);
        for(int value:new int[]{1500,-1500}){
            other.send(480,value);assertArrayEquals(other.record(),q.record());
        }
        assertEquals(other.stop().total(),q.stop().total());balance(q.stop(),640,640,0,0,0);
    }
    @Test void Q01_repeatedClear(){
        q.start("a");q.send(1440,1500);q.record();q.clear(CANCEL);q.clear(CANCEL);
        assertArrayEquals(new short[320],q.record());
        var s=q.stop();balance(s,960,320,640,0,320);
        assertEquals(640,s.removals().getFirst().samples());assertEquals(0,s.removals().getLast().samples());
    }
    @Test void Q02_clearHalfFrame(){
        q.start("a");q.send(720,1500);q.record();q.clear(CANCEL);
        assertArrayEquals(new short[320],q.record());balance(q.stop(),480,320,160,0,320);
    }
    @Test void Q03_replaceKeepsOnlyNewGeneration(){
        q.start("a");q.send(1440,1500);q.record();q.clear(REPLACE);
        q.start("b");q.send(480,-1500);assertArrayEquals(tone(320,-1500),q.record());
        var s=q.stop();balance(s,1280,640,640,0,0);
        assertEquals(REPLACE,s.removals().getFirst().cause());assertEquals(640,s.replies().getFirst().samples().cleared());
    }
    @Test void G01_doneWhileStillQueued(){
        q.start("a");q.send(960,1500);q.done();q.record();
        var s=q.stop();balance(s,640,320,0,320,0);
        assertEquals(0,s.replies().getFirst().endMs());assertEquals(s.total(),s.replies().getFirst().samples());
    }
    @Test void G02_mixedFrame(){
        q.start("a");q.send(240,1500);q.done();q.start("b");q.send(480,-1500);
        var f=q.record();assertEquals(1500,f[159]);assertEquals(-1500,f[160]);
        var s=q.stop();balance(s,480,320,0,160,0);
        assertEquals(new PlayoutMeter.Balance(160,160,0,0,0),s.replies().getFirst().samples());
        assertEquals(new PlayoutMeter.Balance(320,160,0,160,0),s.replies().getLast().samples());
        assertTrue(q.log.trace.snapshot().points().stream().noneMatch(p->p.event().equals("first_voice")));
    }
    @Test void G03_nextInputCannotTakeQueuedSamples(){
        q.start("a");q.send(960,1500);q.done();q.log.trace.input(2);q.start("b");q.send(480,-1500);
        for(int i=0;i<2;i++)assertArrayEquals(tone(320,1500),q.record());
        var s=q.stop();balance(s,960,640,0,320,0);
        assertEquals(1,s.replies().getFirst().turn());assertEquals(640,s.replies().getFirst().samples().written());
        assertEquals(2,s.replies().getLast().turn());assertEquals(320,s.replies().getLast().samples().pending());
    }
}
