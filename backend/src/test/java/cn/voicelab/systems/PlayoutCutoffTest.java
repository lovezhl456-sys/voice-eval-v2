package cn.voicelab.systems;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.control.Session;
import cn.voicelab.control.Timeline;
import cn.voicelab.evaluation.Playback;
import cn.voicelab.evaluation.Recording;
import cn.voicelab.library.Library;
import cn.voicelab.library.Sample;
import java.math.BigDecimal;
import java.util.List;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PlayoutCutoffTest {
    private static SyntheticDownlink prefix(int source){
        var q=new SyntheticDownlink();
        q.start("first");q.send(source,1500);q.record();
        return q;
    }
    private static void intervene(SyntheticDownlink q,int action){
        switch(action){
            case 1 -> q.send(240,1500);
            case 2 -> q.clear(PlayoutMeter.Removal.CANCEL);
            case 3 -> q.done();
            default -> fail();
        }
    }

    // 明确封存位置，拒绝关闭时重新取样。回调在独立线程运行，等待信号而非依赖 sleep。
    private static void order(int action,boolean before,long in,long cleared,long pending)throws Exception{
        try(var pool=Executors.newSingleThreadExecutor()){
            for(int repeat=0;repeat<20;repeat++){
                var q=prefix(action==2?720:480);
                var release=new CountDownLatch(1);
                var callback=pool.submit(()->{release.await();intervene(q,action);return true;});
                if(before){release.countDown();callback.get(3,TimeUnit.SECONDS);}
                var s=q.stop();
                release.countDown();callback.get(3,TimeUnit.SECONDS);
                q.queue.clear();q.meter.seal(2000,"ERROR",true);
                assertSame(s,q.meter.snapshot());
                assertEquals(new PlayoutMeter.Balance(in,320,cleared,pending,0),s.total());
                assertEquals(20,s.endMs());
                var reply=s.replies().getFirst();
                assertEquals(before&&action==3,reply.endMs()!=null);
                assertEquals(before&&action==2,reply.cancelMs()!=null);
                assertEquals(Json.write(s),Json.write(q.log.trace.snapshot().playout()));
            }
        }
    }
    @Test void F01_enqueueBefore()throws Exception{order(1,true,480,0,160);}
    @Test void F02_enqueueAfter()throws Exception{order(1,false,320,0,0);}
    @Test void F03_cancelBefore()throws Exception{order(2,true,480,160,0);}
    @Test void F04_cancelAfter()throws Exception{order(2,false,480,0,160);}
    @Test void F05_doneBefore()throws Exception{order(3,true,320,0,0);}
    @Test void F06_doneAfter()throws Exception{order(3,false,320,0,0);}

    @Test void F07_clearDuringWrite(){
        var q=new SyntheticDownlink();q.start("first");q.send(960,1500);
        short[] output=q.take();q.clear(PlayoutMeter.Removal.CANCEL);
        assertEquals(1500,output[319]);q.written();
        assertEquals(new PlayoutMeter.Balance(640,320,320,0,0),q.stop().total());
    }
    @Test void F08_onlyRealizableStates()throws Exception{
        try(var pool=Executors.newSingleThreadExecutor()){
            for(int cut=0;cut<3;cut++)for(int i=0;i<20;i++){
                var q=prefix(480);
                if(cut==0)q.stop();
                pool.submit(()->q.send(240,1500)).get(3,TimeUnit.SECONDS);
                if(cut==1)q.stop();
                pool.submit(q::done).get(3,TimeUnit.SECONDS);
                var s=q.stop();
                assertEquals(cut==0?0:160,s.total().pending());
                assertEquals(cut==2,s.replies().getFirst().endMs()!=null);
            }
        }
    }
    @Test void F09_raceTakeAndArrival()throws Exception{
        try(var pool=Executors.newFixedThreadPool(2)){
            for(int mode=0;mode<3;mode++)for(int i=0;i<20;i++){
                var q=new SyntheticDownlink();
                q.start("answer");
                var gate=new CountDownLatch(1);
                var input=pool.submit(()->{gate.await();q.send(240,1500);return true;});
                short[] output;
                if(mode==0){gate.countDown();input.get(3,TimeUnit.SECONDS);output=q.take();}
                else if(mode==1){output=q.take();gate.countDown();}
                else{
                    var take=pool.submit(()->{gate.await();return q.take();});
                    gate.countDown();output=take.get(3,TimeUnit.SECONDS);
                }
                input.get(3,TimeUnit.SECONDS);q.written();
                var s=q.stop();
                int used=output[0]==1500?160:0;
                assertEquals(mode==0?160:mode==1?0:used,used);
                for(int j=0;j<320;j++)assertEquals(j<used?1500:0,output[j]);
                assertEquals(320-used,s.padding());
                assertEquals(new PlayoutMeter.Balance(160,used,0,160-used,0),s.total());
            }
        }
    }

    // 走真实 Playback 的一次 20 ms 固定窗口。关闭回调故意修改队列并重新尝试封存。
    private Recording playback(boolean failBeforeAppend){
        var target=new Target("loop","合成","1","STREAM",new Target.Config("","","","","","",0,0,0,0,BigDecimal.ZERO),true);
        var spec=new Sample.Spec(List.of("x"),"","",0,20,"pcm","{\"audio_window\":{\"duration_s\":0.020,\"action\":\"回答\",\"ends\":[0]}}");
        var sample=new Sample("x","合成","SINGLE","x",spec,"BENCH",null);
        var library=new Library(null,null){
            @Override public List<short[]> recordings(Sample s){return List.of(new short[320]);}
        };
        var connections=new Connections(){
            @Override public Session open(Target t,Timeline log,String instruction,BooleanSupplier stopped){
                var meter=log.trace.playout();
                var line=new Downlink(meter);
                var trace=new ResponseTrace(log.trace,"stream");
                return new Session(){
                    public short[] tick(short[] x){
                        trace.start("a");
                        line.audio(SyntheticDownlink.packet(960,i->1500),"a",trace);
                        return line.frame(log);
                    }
                    public void endOfInput(){if(failBeforeAppend)throw new Problem("合成写轨前停止");}
                    public boolean busy(){
                        assertTrue(Thread.holdsLock(this),"截止读取须与适配回调串行");
                        return line.available();
                    }
                    public void close(){
                        assertTrue(meter.frozen());
                        line.clear();meter.seal(100,"ERROR",false);
                        log.add("realtime.release","未收到关闭确认");
                    }
                };
            }
        };
        return new Playback(null,connections,library,null).run(sample,target,"DIRECT","",()->false,x->{},"",false);
    }
    @Test void F10_inFlightOnFailure(){
        var r=playback(true);
        assertEquals(0,r.assistant().length);
        assertEquals("ERROR",r.observation().verdict());
        var p=r.observation().trace().playout();
        assertEquals(0,p.path("endMs").intValue());
        assertEquals(320,p.at("/total/inFlight").intValue());
        assertEquals(320,p.at("/total/pending").intValue());
        assertEquals(0,p.at("/total/written").intValue());
    }
    @Test void F11_sealedBeforeClose(){
        for(int i=0;i<2;i++){
            var r=playback(false);assertEquals(320,r.assistant().length);
            var p=r.observation().trace().playout();
            assertEquals(20,p.path("endMs").intValue());
            assertEquals(320,p.at("/total/written").intValue());
            assertEquals(320,p.at("/total/pending").intValue());
            assertEquals(0,p.at("/total/cleared").intValue());
            assertTrue(r.observation().events().stream().anyMatch(e->e.type().equals("realtime.release")));
        }
    }
    @Test void H01_eventOverflowKeepsOnlyIndependentFacts(){
        // 初始化五个关键点。1018 次补充后，最后一格刚好容纳结束事件。
        for(int limit:new int[]{1018,1019}){
            var q=prefix(480);
            for(int i=0;i<limit;i++)q.log.trace.recognition(true);
            q.done();var s=q.stop();
            var points=q.log.trace.snapshot();
            assertTrue(points.points().size()<=1024);
            assertEquals(limit==1019,points.dropped()>0);
            assertEquals(limit!=1019,points.points().stream().anyMatch(p->p.event().equals("end")));
            assertEquals(0,s.replies().getFirst().endMs());
            assertEquals(320,s.total().written());
        }
    }
}
