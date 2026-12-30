package cn.voicelab.control;

import java.util.concurrent.CancellationException;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ClockTest {
    @Test void deadlineIsAbsoluteAndNeverEarly()throws Exception{
        try(var clock=new Clock()){
            long before=System.nanoTime();
            for(int ms=0;ms<=100;ms+=20){
                clock.tick(ms);
                assertTrue(System.nanoTime()-before>=ms*1_000_000L);
            }
            int lag=clock.lag();
            clock.tick(0);
            assertTrue(clock.lag()>=100 && clock.lag()>=lag);
        }
    }

    @Test void fixedFramesNeverStartEarlyAndCanBeInterrupted()throws Exception{
        try(var clock=Clock.forFixedFrames()){
            long start=System.nanoTime();
            for(int ms=0;ms<=100;ms+=20){
                clock.tick(ms);
                assertTrue(System.nanoTime()-start>=ms*1_000_000L);
            }
            clock.tick(0);
            assertTrue(clock.lag()>=100);
            Thread.currentThread().interrupt();
            try{assertThrows(CancellationException.class,()->clock.tick(5000));}
            finally{Thread.interrupted();}
        }
    }

    @Test void cancellationReleasesTheTimer()throws Exception{
        try(var clock=new Clock()){
            clock.tick(0);
            Thread.currentThread().interrupt();
            try{assertThrows(CancellationException.class,()->clock.tick(5000));}
            finally{Thread.interrupted();}
        }
    }
}
