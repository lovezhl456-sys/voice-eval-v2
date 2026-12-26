package cn.voicelab.evaluation;

import cn.voicelab.common.Json;
import cn.voicelab.control.Timeline;
import cn.voicelab.library.Sample;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ObservationTraceTest {
    @Test void legacyRecordAndCurrentRecordingUseTheSameVerdict(){
        var spec=new Sample.Spec(List.of("clip"),"测试","",0,800,"pcm","{\"eot\":0.85}");
        var sample=new Sample("test","测试","SINGLE","hash",spec,"BENCH",1);
        var timeline=new Timeline();
        timeline.trace.observe("sip");
        var m=new Measurements(sample,timeline);
        short[] loud=new short[320];Arrays.fill(loud,(short)700);
        timeline.at(0);timeline.trace.input(1);
        m.input(loud,0,200);
        timeline.at(620);m.output(loud,620);
        var result=m.result(1500,0,"");
        assertEquals(-230,result.firstMs());
        assertEquals("EARLY",result.verdict());
        assertEquals(620,result.trace().points().getLast().ms());
        assertEquals("sip",result.trace().observer());
        assertNull(result.trace().points().getLast().generation());
        assertEquals(result,Json.read(Json.write(result),Observation.class));
        var old=Json.parse(Json.write(result));
        ((com.fasterxml.jackson.databind.node.ObjectNode)old).remove("trace");
        var restored=Json.read(old.toString(),Observation.class);
        assertNull(restored.trace());
        assertEquals(old,Json.parse(Json.write(restored)));
        assertEquals(result.timings(),restored.timings());
    }

    @Test void requestsKeepTheirOwnerAndIndependentMonotonicDurations()throws Exception{
        var log=new Timeline();
        log.trace.observe("direct");
        log.at(0);log.trace.input(1);
        var gen=log.trace.next();
        var first=log.trace.within(gen,()->log.trace.start("tts","http"));
        var second=log.trace.within(gen,()->log.trace.start("tts","http"));
        log.trace.finish(second,true);
        log.at(200);log.trace.input(2);
        log.trace.cancel(gen,"controller");
        log.trace.finish(first,true);
        var points=log.trace.snapshot().points();
        var last=points.getLast();
        assertEquals("late",last.status());
        assertEquals(first.span(),last.span());
        assertEquals(1,last.turn());
        assertEquals(1,last.generation());
        var ok=points.stream().filter(p->p.event().equals("end")&&p.status().equals("observed")).toList();
        assertEquals(1,ok.size());
        assertEquals(second.span(),ok.getFirst().span());
        assertTrue(ok.getFirst().durationUs()>=0);
        assertEquals("monotonic",ok.getFirst().clock());
        assertTrue(points.stream().noneMatch(p->p.event().equals("first_delta")));
    }

    @Test void traceLimitDoesNotEvictScoringEvents(){
        var log=new Timeline();
        log.trace.observe("direct");log.at(0);
        for(int i=0;i<1028;i++)log.trace.media(null,"response","start","gateway");
        log.add("play.start","开始播报");
        assertEquals(1,log.events().size());
        for(int i=0;i<1024;i++)log.add("test","test");
        var result=log.trace.snapshot();
        assertEquals(1024,result.points().size());
        assertEquals(4,result.dropped());assertEquals(1,result.legacyDropped());
        log.trace.truncate(1000);
        assertEquals(result,log.trace.snapshot());
    }

    @Test void failedOfflineRecognitionNeverCreatesAnAudioTimestamp(){
        var log=new Timeline();
        log.trace.observe("asr");log.trace.input(1);
        var request=log.trace.start("asr","local");
        log.trace.finish(request,false);
        var result=log.trace.snapshot();
        var end=result.points().getLast();
        assertEquals("failed",end.status());
        assertEquals("asr",end.stage());
        assertEquals(1,end.turn());
        assertNull(end.generation());
        assertTrue(result.points().stream().allMatch(e->e.ms()==null));
    }

    @Test void playbackLevelExpiresAfterReadFrameChangeOrArrayChange(){
        var log=new Timeline();log.trace.observe("direct");
        log.at(0);log.trace.input(1);
        var owner=log.trace.next();
        short[] pcm=new short[320];
        Arrays.fill(pcm,(short)99);
        log.playout(owner,pcm);
        assertEquals(99,log.outputLevel(pcm));
        Arrays.fill(pcm,(short)98);
        assertEquals(98,log.outputLevel(pcm));
        log.playout(owner,pcm);
        assertEquals(0,log.outputLevel(new short[320]));
        log.playout(owner,pcm);
        log.at(20);Arrays.fill(pcm,(short)100);
        assertEquals(100,log.outputLevel(pcm));
        log.playout(owner,pcm);
        assertEquals(100,log.outputLevel(pcm));
        assertEquals("first_voice",log.trace.snapshot().points().getLast().event());
    }

    @Test void oldTailIsNotASecondUnassignedVoice(){
        var log=new Timeline();log.trace.observe("direct");
        log.at(0);log.trace.input(1);
        var owner=log.trace.next();
        short[] pcm=new short[320];Arrays.fill(pcm,(short)100);
        log.playout(owner,pcm);
        log.at(400);log.trace.input(2);
        log.playout(owner,pcm);log.trace.unassignedVoice(400);
        var voices=log.trace.snapshot().points().stream().filter(p->p.event().equals("first_voice")).toList();
        assertEquals(1,voices.size());assertEquals(1,voices.getFirst().turn());
    }

    @Test void cancelledWorkerAndReusedThreadAreIndependent()throws Exception{
        var log=new Timeline();log.trace.observe("direct");
        log.at(0);log.trace.input(1);
        var old=log.trace.next();
        var started=new java.util.concurrent.CountDownLatch(1);
        var proceed=new java.util.concurrent.CountDownLatch(1);
        try(var pool=java.util.concurrent.Executors.newSingleThreadExecutor()){
            var worker=pool.submit(()->log.trace.within(old,()->{
                started.countDown();
                if(!proceed.await(2,java.util.concurrent.TimeUnit.SECONDS))throw new AssertionError();
                var request=log.trace.start("tts","http");
                log.trace.finish(request,true);
                throw new IllegalStateException();
            }));
            assertTrue(started.await(2,java.util.concurrent.TimeUnit.SECONDS));
            log.at(20);log.trace.input(2);log.trace.cancel(old,"controller");
            proceed.countDown();
            assertThrows(java.util.concurrent.ExecutionException.class,worker::get);
            pool.submit(()->log.trace.start("asr","http")).get();
        }
        var data=log.trace.snapshot().points();
        var late=data.stream().filter(p->p.stage().equals("tts")).toList();
        assertEquals(2,late.size());
        assertTrue(late.stream().allMatch(p->p.status().equals("late")&&p.turn()==1&&p.generation()==1));
        assertNull(data.getLast().generation());
        assertEquals(2,data.getLast().turn());
        assertEquals("observed",data.getLast().status());
    }
}
