package cn.voicelab.systems;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.control.Timeline;
import com.sun.net.httpserver.HttpServer;
import java.math.BigDecimal;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static cn.voicelab.systems.LocalCascade.Stage.*;

class LocalCascadeTest {
    private Target target(String model,String key){
        var config=new Target.Config(ASR.url(),ANSWER.url(),TTS.url(),model,"test-voice",key,400,100,100,0,new BigDecimal("0.05"));
        return new Target("id","test","r","CASCADE",config,true);
    }
    private String catalog(){
        return Json.write(Map.of("data",Arrays.stream(LocalCascade.Stage.values()).map(stage->
            Map.of("id",stage.workflow,"endpoint","/v1"+stage.path,"upstream_model",stage.model,
                "provider",stage.provider,"external",stage==ANSWER,"revision",7)).toList()));
    }

    @Test void guardsVersionAndBudgetBeforeSending(){
        assertEquals("7",LocalCascade.revision(catalog()));
        for(var wrong:List.of(catalog().replace("false","true"),catalog().replace("true","false"),catalog().replace("openai","qwen"),catalog().replace("qwen3-asr","cloud-asr"),
                catalog().replace("eval.tts","wrong"),catalog().replaceFirst("\"revision\":7","\"revision\":9"),
                catalog().replace("kokoro","gpt"),catalog().replace("voice","remote"))){
            assertThrows(Problem.class,()->LocalCascade.revision(wrong));
        }
        var targets=new Targets(null,"https://example.test","",null);
        targets.check(target("eval.answer",""));
        assertThrows(Problem.class,()->targets.check(target("other","")));
        assertThrows(Problem.class,()->targets.check(target("eval.answer","VOICE_KEY_OLD")));
        assertThrows(Problem.class,()->targets.endpoint("http://127.0.0.1:08790/v1/responses"));
        var config=new Target.Config("http://127.0.0.1:9999/asr","https://example.test/answer",
                "http://127.0.0.1:9999/tts","model","voice","",400,100,100,0,BigDecimal.ZERO);
        assertThrows(Problem.class,()->targets.register(new Targets.Input("external","r","CASCADE",config)));
    }

    record Seen(String path,com.sun.net.httpserver.Headers headers,byte[] body){}
    @Test void threeStagesShareOneVersionAndFailClosedWithoutRetry()throws Exception{
        var seen=new CopyOnWriteArrayList<Seen>();
        var server=HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        short[] voice=new short[320];
        voice[1]=123;
        server.createContext("/v1/",exchange->{
            try(exchange){
                String path=exchange.getRequestURI().getPath();
                var request=new Seen(path,exchange.getRequestHeaders(),exchange.getRequestBody().readAllBytes());
                seen.add(request);
                byte[] body;
                if(path.equals("/v1/models"))body=catalog().getBytes(StandardCharsets.UTF_8);
                else{
                    var stage=Arrays.stream(LocalCascade.Stage.values()).filter(s->path.equals("/v1"+s.path)).findFirst().orElseThrow();
                    var headers=exchange.getResponseHeaders();
                    headers.add("X-Gateway-Model",stage.model);
                    headers.add("X-Gateway-Provider",stage.provider);
                    headers.add("X-Gateway-Workflow",stage.workflow);
                    headers.add("X-Gateway-Revision",seen.size()>4?"8":"7");
                    body=switch(stage){
                        case ASR -> "{\"text\":\"几点？\"}".getBytes(StandardCharsets.UTF_8);
                        case ANSWER -> "{\"choices\":[{\"message\":{\"content\":\"九点\"}}]}".getBytes(StandardCharsets.UTF_8);
                        case TTS -> Audio.wav(voice);
                    };
                }
                exchange.sendResponseHeaders(200,body.length);
                exchange.getResponseBody().write(body);
            }
        });
        try{
            server.start();
            String origin="http://127.0.0.1:"+server.getAddress().getPort()+"/v1";
            var speech=new HttpSpeech(target("eval.answer",""),new Timeline(),new LocalCascade(origin));
            var reply=speech.respond(voice,List.of(),"简短回答",event->{});
            assertEquals("几点？",reply.heard());
            assertEquals("九点",reply.text());
            assertArrayEquals(voice,reply.voice());
            assertEquals(4,seen.size());
            for(var stage:LocalCascade.Stage.values()){
                var r=seen.get(stage.ordinal()+1);
                assertEquals("/v1"+stage.path,r.path());
                assertNull(r.headers().getFirst("Authorization"));
                assertEquals(stage.provider,r.headers().getFirst("X-Gateway-Expected-Provider"));
                assertEquals(stage.model,r.headers().getFirst("X-Gateway-Expected-Model"));
                assertEquals("7",r.headers().getFirst("X-Gateway-Expected-Revision"));
            }
            String upload=new String(seen.get(1).body(),StandardCharsets.ISO_8859_1);
            assertTrue(upload.contains("name=\"model\"\r\n\r\neval.asr"));
            assertTrue(upload.contains("filename=\"turn.wav\""));
            assertTrue(upload.contains(new String(Audio.wav(voice),StandardCharsets.ISO_8859_1)));
            var answer=Json.parse(new String(seen.get(2).body(),StandardCharsets.UTF_8));
            assertEquals("eval.answer",answer.get("model").asText());
            assertEquals(240,answer.get("max_completion_tokens").asInt());
            assertEquals("none",answer.get("reasoning_effort").asText());
            assertFalse(answer.get("store").asBoolean());
            assertFalse(answer.has("max_tokens"));
            assertEquals("几点？",answer.at("/messages/1/content").asText());
            var tts=Json.parse(new String(seen.get(3).body(),StandardCharsets.UTF_8));
            assertEquals("九点",tts.get("input").asText());
            assertEquals("wav",tts.get("response_format").asText());
            assertEquals("eval.tts",tts.get("model").asText());
            assertThrows(Problem.class,()->speech.recognize(voice));
            assertEquals(5,seen.size());
        }finally{server.stop(0);}
    }
    @Test void paidStreamsArePinnedToOneFeeAndNeedManualApproval(){
        var targets=new Targets(null,"","",null);
        for(int port:List.of(21675,21676)){
            for(String amount:List.of("0","0.05","0.45")){
                var c=new Target.Config("","tcp://127.0.0.1:"+port,"","agent","","",360,100,320,0,new BigDecimal(amount));
                var t=new Target("id","model","v","STREAM",c,true);
                assertTrue(t.needsGptConfirmation());
                assertFalse(t.interactive());
                assertFalse(t.supports("LIVE"));
                assertTrue(t.supports("BARGE"));
                if(amount.equals(port==21675?"0.05":"0.45"))targets.check(t);
                else assertThrows(Problem.class,()->targets.check(t));
            }
        }
    }
}
