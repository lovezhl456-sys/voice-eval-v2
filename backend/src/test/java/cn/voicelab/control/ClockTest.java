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

    @Test void fixedThreadUsesOneOriginAndCanReleaseTwice()throws Exception{
        var timer=new java.util.concurrent.FutureTask<>(()->{
            String mode=null;
            int previous=Thread.currentThread().getPriority();
            for(int attempt=0;attempt<2;attempt++){
                try(var clock=Clock.forFixedFrames()){
                    assertThrows(IllegalStateException.class,()->clock.fixedAt(0));
                    long origin=clock.startFixed();
                    assertThrows(IllegalStateException.class,clock::startFixed);
                    clock.fixedAt(5_000_000L);
                    assertTrue(System.nanoTime()-origin>=5_000_000L);
                    if(clock.waits()>0){
                        assertTrue(clock.enteredUs()>=0);
                        assertTrue(clock.returnedUs()>=clock.enteredUs());
                        assertTrue(clock.resumedUs()>=clock.returnedUs()-clock.calibrationNs()/1000-1);
                        assertTrue(clock.resumedUs()<=(System.nanoTime()-origin)/1000);
                    }
                    clock.fixedAt(25_000_000L);
                    if(clock.selections()>0){
                        assertEquals("JAVA_KQUEUE",clock.strategy());
                        assertTrue(clock.selectedUs()>=0&&clock.selectedUs()<=clock.selectReturnedUs());
                        assertTrue(clock.selectReturnedUs()<=(System.nanoTime()-origin)/1000);
                    }
                    clock.fixedAt(0);
                    assertEquals(0,clock.selections());
                    assertEquals(0,clock.waits());
                    assertEquals(-1,clock.resumedUs());
                    if(mode!=null)assertEquals(mode,clock.strategy());
                    mode=clock.strategy();
                    Thread.currentThread().interrupt();
                    try{assertThrows(CancellationException.class,()->clock.fixedAt(1_000_000_000L));}
                    finally{Thread.interrupted();}
                }
                assertEquals(previous,Thread.currentThread().getPriority());
            }
            return mode;
        });
        Thread.ofPlatform().name("fixed-clock-test").start(timer);
        String mode=timer.get(5,java.util.concurrent.TimeUnit.SECONDS);
        assertNotNull(mode);
        System.out.println("同一线程两次申请、取消和释放固定时钟 "+mode);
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
