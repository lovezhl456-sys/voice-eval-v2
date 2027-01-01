package cn.voicelab.evaluation.fixed;

import cn.voicelab.common.Json;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static cn.voicelab.evaluation.fixed.TimingStop.Stage.*;

class TimingStopTest {
    @Test void boundaryIncludesEqualityEvenForTheLastWrittenPacket(){
        for(var phase:TimingStop.Stage.values()){
            boolean bye=phase==PLANNED_BYE||phase==BYE;
            boolean written=phase==AFTER_WRITE;
            int index=bye?1100:260;
            int sent=index+(written?1:0);
            long due=index*20_000L;
            assertNull(TimingStop.check(phase,sent,1100,due+19999,20,"test"));
            for(int delay:new int[]{20000,20001,68377}){
                var stop=TimingStop.check(phase,sent,1100,due+delay,20,"test");
                assertEquals(bye?null:index,stop.frameIndex());
                assertEquals(bye?null:written,stop.written());
                assertEquals(delay,stop.lagUs());
                assertEquals(sent,stop.sent());
                assertEquals(due,stop.plannedUs());
                assertEquals(stop,Json.read(Json.write(stop),TimingStop.class));
                if(delay==20000)System.out.println("19,999 微秒未触发，20,000 微秒触发 "+Json.write(stop));
            }
        }
        assertThrows(IllegalArgumentException.class,()->TimingStop.check(BYE,1099,1100,0,20,"test"));
        assertThrows(IllegalArgumentException.class,()->TimingStop.check(DISPATCH,1100,1100,0,20,"test"));
    }

    @Test void isolatedThirteenMillisecondDelayPreservesOriginalDeadline(){
        long previous=0;
        for(int i=0;i<1100;i++){
            long actual=FrameCadence.due(i,previous)+(i==260?13_000_000L:0L);
            assertTrue(actual>=20_000_000L*i);
            if(i>0)assertTrue(actual-previous>=18_000_000L);
            if(i<260||i>=267)assertEquals(i*20_000_000L,actual);
            assertNull(TimingStop.check(AFTER_WRITE,i+1,1100,actual/1000,20,"test"));
            previous=actual;
        }
    }
}
