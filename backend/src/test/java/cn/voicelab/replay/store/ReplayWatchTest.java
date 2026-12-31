package cn.voicelab.replay.store;

import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(8)
class ReplayWatchTest {
    @Test void finishDuringQueryWaitsWithoutInterruptingTheConnection()throws Exception{
        var started=new CountDownLatch(1);
        var release=new CountDownLatch(1);
        var abort=new AtomicBoolean();
        var checks=new AtomicInteger();
        var watch=new ReplayWatch(()->{
            checks.incrementAndGet();
            started.countDown();
            try{release.await();return false;}
            catch(InterruptedException e){throw new IllegalStateException("连接中断",e);}
        },abort);
        assertTrue(started.await(3,TimeUnit.SECONDS));
        var closing=new CountDownLatch(1);
        var done=new CountDownLatch(1);
        var helper=Thread.startVirtualThread(()->{
            closing.countDown();
            watch.close();
            done.countDown();
        });
        try{
            assertTrue(closing.await(2,TimeUnit.SECONDS));
            assertFalse(done.await(220,TimeUnit.MILLISECONDS));
        }finally{release.countDown();helper.join();}
        assertFalse(abort.get());
        assertEquals(1,checks.get());
    }

    @Test void requestedStopAndLostConnectionBothCancel()throws Exception{
        for(boolean failed:new boolean[]{false,true}){
            var abort=new AtomicBoolean();
            var checked=new CountDownLatch(1);
            try(var watch=new ReplayWatch(()->{
                checked.countDown();
                if(failed)throw new IllegalStateException("连接断开");
                return true;
            },abort)){
                assertTrue(checked.await(3,TimeUnit.SECONDS));
            }
            assertTrue(abort.get());
        }
    }

    @Test void closingWorkerPreservesInterruptionAndReleasesTheMonitor()throws Exception{
        var abort=new AtomicBoolean();
        var checked=new CountDownLatch(1);
        var release=new CountDownLatch(1);
        var watch=new ReplayWatch(()->{
            checked.countDown();
            try{release.await();return false;}
            catch(InterruptedException e){throw new IllegalStateException(e);}
        },abort);
        assertTrue(checked.await(3,TimeUnit.SECONDS));
        var kept=new AtomicBoolean();
        var owner=Thread.startVirtualThread(()->{
            Thread.currentThread().interrupt();
            watch.close();
            kept.set(Thread.currentThread().isInterrupted());
        });
        try{
            long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(2);
            while(!abort.get()&&System.nanoTime()<deadline)Thread.sleep(5);
            assertTrue(abort.get());
            assertTrue(owner.isAlive());
        }finally{release.countDown();owner.join();}
        assertTrue(kept.get());
    }
}
