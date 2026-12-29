package cn.voicelab.systems;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.common.Json;
import cn.voicelab.control.Timeline;
import java.io.*;
import java.math.BigDecimal;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class StreamDeliveryTest {
    private static List<Integer> receive(ServerSocket listener)throws IOException{
        try(Socket s=listener.accept()){
            s.setSoTimeout(2000);
            var reader=new BufferedReader(new InputStreamReader(s.getInputStream(),StandardCharsets.UTF_8));
            var open=Json.parse(reader.readLine());
            assertEquals("open",open.path("type").asText());
            s.getOutputStream().write("{\"type\":\"ready\",\"protocol\":\"voice-eval/1\",\"version\":\"syn\"}\n".getBytes(StandardCharsets.UTF_8));
            List<Integer> frames=new ArrayList<>();
            while(true){
                var line=reader.readLine();
                assertNotNull(line,"不能在结束事件前断开");
                var event=Json.parse(line);
                if(event.path("type").asText().equals("close"))return frames;
                assertEquals("input.audio",event.path("type").asText());
                frames.add(event.path("index").intValue());
            }
        }
    }
    @Test void acceptedLastFramePrecedesTerminalEvenAtImmediateClose()throws Exception{
        // 连续写入后立刻收尾，主动暴露旧版 outbound.clear 与最后一次发送的竞争。
        try(var listener=new ServerSocket(0,1,InetAddress.getByName("127.0.0.1"));
            var pool=Executors.newSingleThreadExecutor()){
            var cfg=new Target.Config("","tcp://127.0.0.1:"+listener.getLocalPort(),"","native","","",200,80,160,0,BigDecimal.ZERO);
            var target=new Target("test","合成","syn","STREAM",cfg,true);
            for(int i=0;i<20;i++){
                var received=pool.submit(()->receive(listener));
                var log=new Timeline();log.trace.observe("direct");log.trace.measurePlayout(PlayoutMeter.Transport.STREAM);
                try(var session=new StreamSession(target,log,"")){
                    for(int n=0;n<8;n++){
                        log.at(n*20);session.tick(new short[320]);log.trace.playout().written(320);
                    }
                    log.trace.playout().seal(160,"WINDOW",false);
                }
                assertEquals(List.of(0,1,2,3,4,5,6,7),received.get(3,TimeUnit.SECONDS));
                assertTrue(log.events().stream().noneMatch(e->e.type().equals("stream.release")));
                assertEquals(160,log.trace.playout().snapshot().endMs());
            }
        }
    }
}
