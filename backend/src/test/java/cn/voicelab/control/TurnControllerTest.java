package cn.voicelab.control;

import cn.voicelab.audio.Audio;
import java.util.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class TurnControllerTest {
    private final TurnController.Settings cfg=new TurnController.Settings(120,80,100,0);
    private static short[] frame(int value) {
        short[] x=new short[320]; Arrays.fill(x,(short)value);return x;
    }
    @Test void discardLateOutputAndRetainOnlyAudibleHistory() throws Exception {
        var log=new Timeline();
        var started=new CountDownLatch(1); var returned=new CountDownLatch(1);
        List<Integer> sizes=new java.util.concurrent.CopyOnWriteArrayList<>();
        Speech service=(pcm,h,i,progress)->{
            sizes.add(h.size());
            if(pcm[0]==800) {
                started.countDown();
                try{Thread.sleep(3000);}catch(InterruptedException ignored){}
                returned.countDown();
            }
            return new Speech.Reply("输入","回答",frame(pcm[0]));
        };
        try(var control=new TurnController(cfg,log,service,"")){
            for(int i=0;i<12;i++)control.tick(frame(i<6?800:0));
            assertTrue(started.await(1,TimeUnit.SECONDS));
            for(int i=0;i<5;i++)assertEquals(0,control.tick(frame(600))[0]);
            assertTrue(returned.await(1,TimeUnit.SECONDS));
            for(int i=0;i<16;i++) {
                short sample=control.tick(frame(0))[0];
                assertNotEquals(800,sample);
                Thread.sleep(3);
            }
            assertFalse(control.busy());
            for(int i=0;i<15;i++)control.tick(frame(i<6?700:0));
            Thread.sleep(30);
            assertEquals(List.of(0,0,2),sizes);
            assertEquals(1,log.events().stream().filter(e->e.type().equals("play.clear")).count());
        }
    }
}
