package cn.voicelab.evaluation.fixed;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class FrameCadenceTest {
    @Test void noCatchUpBurstAndNoAccumulationOnOrdinaryWrites(){
        long previous=19_999_900L;
        for(int i=1;i<=12;i++){
            long due=FrameCadence.due(i,previous);
            assertTrue(due>=i*20_000_000L);
            assertTrue(due-previous>=18_000_000L);
            assertTrue(due<FrameCadence.limit(i,20));
            previous=due+20_000;
        }
        assertEquals(260_000_000L,FrameCadence.due(13,previous));
    }
    @Test void guardIsAlwaysRelativeToOriginalBoundary(){
        for(int ms:new int[]{1,5,20}){
            for(int i:new int[]{0,1,570,1100,9000}){
                long original=i*20_000_000L+ms*1_000_000L;
                assertEquals(original,FrameCadence.limit(i,ms));
                assertFalse(FixedPlayback.overLimit(original/1000-1,i,ms));
                assertTrue(FixedPlayback.overLimit(original/1000,i,ms));
                assertTrue(FixedPlayback.overLimit(original/1000+1,i,ms));
            }
        }
    }
    @Test void earlierUdpWriteCannotMaskALateCompletedSend(){
        var summary=new FrameCadence(2);
        assertThrows(IllegalStateException.class,()->summary.recordWrite(0,19_999_900));
        summary.boundary(0,0,0,6_000);
        summary.recordWrite(0,19_999_900);
        assertArrayEquals(new long[]{19_999},summary.handedOff());
        assertThrows(IllegalStateException.class,()->summary.recordWrite(0,20_000_000));
        assertFalse(FixedPlayback.overLimit(summary.handedOff()[0],0,20));
        assertTrue(FixedPlayback.overLimit(20_000,0,20));
        summary.boundary(1,41_000_000,41_000_000,41_000_000);
        assertEquals(2,summary.dispatch().length);
        assertEquals(1,summary.handedOff().length);
    }
    @Test void attemptedBoundaryIsNotATransmittedFrame(){
        var summary=new FrameCadence(3);
        assertEquals(0,summary.dispatch().length);
        summary.boundary(0,0,0,6000);
        summary.boundary(1,40_001_500,40_002_500,40_003_500);
        assertArrayEquals(new long[]{0,40001},summary.wake());
        assertArrayEquals(new long[]{0,40002},summary.ready());
        assertArrayEquals(new long[]{6,40003},summary.dispatch());
    }
}
