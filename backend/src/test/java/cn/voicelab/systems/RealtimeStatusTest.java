package cn.voicelab.systems;

import cn.voicelab.common.*;
import cn.voicelab.control.Timeline;
import com.sun.net.httpserver.HttpServer;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CompletableFuture;
import java.time.Duration;
import java.util.ArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class RealtimeStatusTest {
    @Test void resumeNeedsTheSameGuardAtPreflightAndHandshake(){
        var health=Json.parse("""
                {"resume_guard":"resume_v2","atd_yield":"atd_yield_v1"}
                """);
        var session=Json.parse("""
                {"evaluation_policy":"gated_resume","resume_guard":"resume_v2","interruption":"atd_yield_v1"}
                """);
        assertTrue(RealtimeStatus.confirmsPolicy("gated_resume",health,false));
        assertTrue(RealtimeStatus.confirmsPolicy("gated_resume",session,true));
        assertFalse(RealtimeStatus.confirmsPolicy("gated_resume",Json.parse("{}"),false));
        assertFalse(RealtimeStatus.confirmsPolicy("gated_resume",Json.parse("""
                {"resume_guard":"resume_v1","atd_yield":"atd_yield_v1"}
                """),false));
        assertFalse(RealtimeStatus.confirmsPolicy("gated_yield",session,true));
        var downgraded=Json.parse("""
                {"evaluation_policy":"gated_resume","resume_guard":"resume_v2","interruption":"model_yield"}
                """);
        assertFalse(RealtimeStatus.confirmsPolicy("gated_resume",downgraded,true));
        assertTrue(RealtimeStatus.confirmsPolicy("gated_yield",Json.parse("{\"evaluation_policy\":\"gated_yield\"}"),true));
    }
    @Test void resumeUsesWhitelistedCuesAndKeepsPlaybackAndScoringSeparate(){
        var log=new Timeline();
        var evidence=new RealtimeEvidence(log);
        log.at(1040);
        for(String action:new String[]{"hold","continued","reheard","context","expired","fallback","unknown"}){
            evidence.note(Json.parse("{\"type\":\"amphion.resume\",\"reason\":\"private\",\"action\":\""+action+"\",\"quiet_ms\":320}"));
        }
        evidence.note(Json.parse("{\"type\":\"amphion.resume\",\"action\":\"hold\",\"quiet_ms\":-2}"));
        assertEquals(6,log.events().size());
        assertTrue(log.events().stream().allMatch(e->e.ms()==1040&&e.type().startsWith("realtime.gate.")
                &&e.text().contains("320 ms")&&!e.text().contains("private")));
    }
    @Test void describePendingDetailsWithoutCopyingModelText(){
        var log=new Timeline();
        var evidence=new RealtimeEvidence(log);
        evidence.note(Json.parse("""
                {"type":"amphion.resume","action":"hold","reason":"detail","quiet_ms":240,"words":"private"}
                """));
        assertEquals(1,log.events().size());
        var event=log.events().getFirst();
        assertEquals("realtime.gate.hold",event.type());
        assertEquals("提问可能还有补充条件，继续听，距上次检测到人声 240 ms",event.text());
    }
    @Test void reportTheSetupCheckAndNativeCancellationWithoutInferringPlayback(){
        var log=new Timeline();
        var evidence=new RealtimeEvidence(log);
        evidence.note(Json.parse("""
                {"type":"session.updated","session":{"startup_probe_ms":131,"extra":"private"}}
                """));
        evidence.note(Json.parse("""
                {"type":"session.updated","session":{"startup_probe_ms":-1}}
                """));
        evidence.note(Json.parse("""
                {"type":"amphion.resume","action":"withdrawn","response_id":"private"}
                """));
        assertEquals(List.of("realtime.preload","realtime.gate.withdrawn"),
                log.events().stream().map(e->e.type()).toList());
        assertTrue(log.events().stream().allMatch(e->!e.text().contains("private")&&e.ms()==0));
    }
    @Test void waitUntilTheEngineAndDetectorActuallyRelease() throws Exception {
        var count=new AtomicInteger();
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/health",req->{
            int n=count.incrementAndGet();
            var bytes=Json.MAPPER.writeValueAsBytes(Map.of(
                    "ok",true,"service","fish-realtime-mac","sessions",0,
                    "engine",Map.of("generations",n==1?1:0),
                    "atd",Map.of("sessions",n==3?1:0),"evaluation_policies",List.of("native")));
            req.sendResponseHeaders(200,bytes.length);
            try(var out=req.getResponseBody()){out.write(bytes);}
        });
        server.start();
        try {
            var config=new Target.Config("","http://127.0.0.1:"+server.getAddress().getPort(),"",
                    "native","","",240,80,140,0,BigDecimal.ZERO);
            var target=new Target("id","test","r1","FISH",config,true);
            var progress=new ArrayList<String>();
            var log=new Timeline(progress::add);
            RealtimeStatus.awaitFree(target,log,()->false);
            assertEquals(5,count.get());
            assertEquals("realtime.idle",log.events().getFirst().type());
            assertEquals(0,log.now());
            assertTrue(progress.getFirst().contains("尚未送音"));assertEquals("",progress.getLast());
            assertThrows(CancellationException.class,()->RealtimeStatus.awaitFree(target,log,()->true));
            assertEquals(5,count.get());
        } finally{server.stop(0);}
    }
    @Test void cancelledWhileTheWaitingSocketIsOtherwiseSilent(){
        var pending=new CompletableFuture<Boolean>();
        var checks=new AtomicInteger();
        assertThrows(CancellationException.class,()->RealtimeStatus.await(pending,5,()->checks.incrementAndGet()>1));
        assertTrue(pending.isCancelled());
    }
    @Test void aBusyTimeoutIsNotAnAudioAttempt() throws Exception{
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        server.createContext("/health",req->{
            byte[] data=Json.MAPPER.writeValueAsBytes(Map.of("service","fish-realtime-mac","ok",true,"sessions",1,
                    "evaluation_policies",List.of("native")));
            req.sendResponseHeaders(200,data.length);
            try(var out=req.getResponseBody()){out.write(data);}
        });
        server.start();
        try{
            var cfg=new Target.Config("","http://127.0.0.1:"+server.getAddress().getPort(),"",
                    "native","","",240,80,140,0,BigDecimal.ZERO);
            var target=new Target("test","name","r1","FISH",cfg,true);
            var clock=new Timeline();
            assertThrows(cn.voicelab.common.Problem.class,()->RealtimeStatus.awaitFree(target,clock,()->false,Duration.ofMillis(90)));
            assertEquals("realtime.unsent",clock.events().getLast().type());
            assertEquals(0,clock.now());
        }finally{server.stop(0);}
    }
    @Test void backendMayStillBeBusyAfterTheWebsocketClosed(){
        assertFalse(RealtimeStatus.busy(Json.parse("{}")));
        assertTrue(RealtimeStatus.busy(Json.parse("{\"engine\":{\"sessions\":1}}")));
        assertTrue(RealtimeStatus.busy(Json.parse("{\"sessions\":1}")));
        assertTrue(RealtimeStatus.busy(Json.parse("{\"generations\":1}")));
        assertFalse(RealtimeStatus.busy(Json.parse("{\"sessions\":0,\"engine\":{\"generations\":0}}")));
    }
    @Test void summarizeGatewayDataWithoutIncludingContentOrSettingAPlaybackTime(){
        var log=new Timeline();
        var evidence=new RealtimeEvidence(log);
        log.at(800);
        for(int i=0;i<120;i++){
            evidence.note(Json.parse("""
                    {"type":"amphion.frame","frame_ms":92.6,"input_ms":750,"transcript":"不能把这段写进诊断"}
                    """));
            evidence.note(Json.parse("{\"type\":\"fish.gate_wait\",\"response_id\":\"private\"}"));
        }
        evidence.note(Json.parse("{\"type\":\"fish.atd\",\"end_ms\":640}"));
        evidence.note(Json.parse("{\"type\":\"amphion.frame\",\"frame_ms\":\"文本\"}"));
        evidence.received();evidence.received();evidence.finish();
        assertEquals(800,log.now());
        assertEquals(1,log.events().stream().filter(e->"realtime.chunk".equals(e.type())).count());
        assertTrue(log.events().size()<30);
        assertTrue(log.events().stream().anyMatch(e->e.text().contains("93 ms")));
        assertFalse(log.events().stream().anyMatch(e->e.type().startsWith("play.")||e.text().contains("不能")||e.text().contains("private")));
    }
}
