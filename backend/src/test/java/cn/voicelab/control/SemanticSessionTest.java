package cn.voicelab.control;

import org.junit.jupiter.api.Test;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;

class SemanticSessionTest {
    private static short[] block(int value){short[] pcm=new short[320]; Arrays.fill(pcm,(short)value);return pcm;}
    private static class Fake implements Recognition {
        final Queue<String> words=new ConcurrentLinkedQueue<>();
        final AtomicInteger synth=new AtomicInteger();
        volatile int history;
        @Override public Segment recognize(short[] pcm){return new Segment(words.remove(),null);}
        @Override public String answer(String text,List<Speech.Message> h,String instruction){history=h.size();return text;}
        @Override public short[] synthesize(String text){
            synth.incrementAndGet();short[] samples=new short[320*65];
            Arrays.fill(samples,(short)(text.equals("更正")?1200:800));return samples;
        }
    }
    private final Timeline log=new Timeline();
    private final Fake engine=new Fake();
    private final TurnController.Settings cfg=new TurnController.Settings(360,80,200,0);
    private int now;
    private short tick(Session s,int level)throws InterruptedException{
        log.at(now);now+=20;short v=s.tick(block(level))[0];Thread.sleep(2);return v;
    }
    private void start(Session s)throws InterruptedException{
        for(int i=0;i<9;i++)assertEquals(0,tick(s,850));
        for(int i=0;i<50;i++)if(tick(s,0)!=0)return;
        fail("没有开始播音");
    }
    @Test void acknowledgesAndResumesThenDropsSupersededAudio()throws Exception{
        engine.words.addAll(List.of("你好","嗯","更正"));
        try(var s=new SemanticSession(engine,cfg,log,"",true)){
            start(s);
            for(int i=0;i<10;i++)tick(s,140);
            assertEquals(0,tick(s,0));
            boolean resumed=false;
            for(int i=0;i<16;i++)if(tick(s,0)==800)resumed=true;
            assertTrue(resumed);
            for(int i=0;i<10;i++)tick(s,850);
            boolean corrected=false;
            for(int i=0;i<35;i++){
                short v=tick(s,0);
                assertNotEquals(800,v);
                if(v==1200)corrected=true;
            }
            assertTrue(corrected);assertEquals(0,engine.history);
            for(String name:List.of("voice.weak","play.pause","play.resume","play.clear"))
                assertTrue(log.events().stream().anyMatch(e->e.type().equals(name)),name);
        }
    }
    @Test void earlyDraftIsNeverPlayedAfterContinuation()throws Exception{
        engine.words.addAll(List.of("你好","更正"));
        try(var s=new SemanticSession(engine,cfg,log,"",true)){
            for(int i=0;i<6;i++)tick(s,500);
            for(int i=0;i<16;i++)assertEquals(0,tick(s,0));
            assertTrue(engine.synth.get()>0);
            for(int i=0;i<6;i++)assertEquals(0,tick(s,500));
            for(int i=0;i<35;i++)assertNotEquals(800,tick(s,0));
            assertTrue(log.events().stream().anyMatch(e->e.type().equals("draft.cancel")));
        }
    }
    @Test void incompleteSentenceWaitsForMoreSpeech()throws Exception{
        engine.words.add("我想");
        try(var s=new SemanticSession(engine,cfg,log,"",true)){
            for(int i=0;i<10;i++)tick(s,900);
            for(int i=0;i<25;i++)assertEquals(0,tick(s,0));
            assertEquals(0,engine.synth.get());
        }
    }
}
