package cn.voicelab.replay.loop;

import cn.voicelab.common.Json;
import cn.voicelab.replay.engine.Trial.*;
import cn.voicelab.replay.engine.Wire;
import cn.voicelab.replay.model.Scene.*;
import cn.voicelab.systems.Target;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import static cn.voicelab.common.Problem.require;

/** 只绑定随机 IPv4 回环端口，每项试验独占。源端按实际收到的上行序号调度。 */
final class LoopSource implements AutoCloseable {
    private final ServerSocket server;
    private final Thread thread;
    private final List<Wire.Message> packets;
    private final boolean fish,noClose,handshakeFailure;
    private final BooleanSupplier cancelled;
    private final List<byte[]> data;
    private final List<Sent> sent=new ArrayList<>();
    private final List<Long> arrivals=new ArrayList<>();
    private volatile LocalChannel client;
    private volatile boolean stopping;
    private int index,gaps;
    private boolean terminal;
    private String failure="";
    private long start;
    LoopSource(Protocol protocol,List<Wire.Message> input,BooleanSupplier cancelled)throws IOException{
        packets=input;this.cancelled=cancelled;
        fish=protocol==Protocol.FISH;
        data=input.stream().map(m->m.body()==null?new byte[0]:utf8(Json.write(m.body()))).toList();
        handshakeFailure=any(Kind.HANDSHAKE_FAIL);
        noClose=any(Kind.NO_CLOSE);
        server=new ServerSocket(0,2,InetAddress.getByName("127.0.0.1"));
        server.setSoTimeout(6000);
        thread=Thread.ofPlatform().name("voice-media-source").daemon().start(this::serve);
    }
    private boolean any(Kind action){return packets.stream().anyMatch(m->m.delivery().event().kind()==action);}
    private static byte[] utf8(String string){return string.getBytes(StandardCharsets.UTF_8);}
    Target target(){
        var url=(fish?"http":"tcp")+"://127.0.0.1:"+server.getLocalPort();
        return new Target("private","合成回环","lab-1",fish?"FISH":"STREAM",
            new Target.Config("",url,"","native","","",200,80,160,0,BigDecimal.ZERO),true);
    }
    private void serve(){
        try{
            for(int i=0;i<3&&!stopping;i++){
                try(var channel=new LocalChannel(server.accept(),fish)){
                    client=channel;
                    if(!channel.open())continue;
                    if(handshakeFailure){failure="HANDSHAKE";return;}
                    if(fish)channel.send(utf8("{\"type\":\"session.created\"}"),false);
                    var request=channel.receive();
                    require((fish?"session.update":"open").equals(request.path("type").asText()),"回环协议握手无效");
                    channel.send(utf8(fish?"{\"type\":\"session.updated\",\"session\":{\"evaluation_policy\":\"native\"}}":
                        "{\"type\":\"ready\",\"protocol\":\"voice-eval/1\",\"version\":\"lab-1\"}"),false);
                    start=System.nanoTime();
                    handle(channel);
                    return;
                }
            }
        }catch(Exception error){
            if(!stopping&&!terminal&&!cancelled.getAsBoolean()&&failure.isEmpty())failure="INTERRUPTED";
        }
    }
    private void handle(LocalChannel channel)throws IOException,InterruptedException{
        while(!stopping&&arrivals.size()<=3000){
            var request=channel.receive();
            String type=request.path("type").asText();
            if(type.equals("session.end")||type.equals("stop")||type.equals("close")){
                terminal=true;
                if(noClose){failure="NO_CLOSE";Thread.sleep(1750);}
                else channel.acknowledge();
                return;
            }
            require((fish?"input_audio_buffer.append":"input.audio").equals(type),"不支持的回环上行");
            int frame=arrivals.size();
            if(!fish&&request.path("index").asInt(-1)!=frame)gaps++;
            if(Base64.getDecoder().decode(request.path(fish?"audio":"pcm").asText()).length!=960)gaps++;
            arrivals.add((System.nanoTime()-start)/1000);
            if(cancelled.getAsBoolean())return;
            while(index<packets.size()){
                var m=packets.get(index);var e=m.delivery().event();
                // 源端按第 n 个上行请求准备第 n+1 帧。真正归属以接收临界区记录为准。
                if(e.frame()>frame+1)break;
                int i=index++;
                if(e.kind()==Kind.DISCONNECT){failure="DISCONNECT";return;}
                if(m.body()==null)continue;
                if(stopping||cancelled.getAsBoolean())return;
                channel.send(data.get(i),e.fragment());
                sent.add(new Sent(m.delivery().sequence(),frame,(System.nanoTime()-start)/1000,e.fragment()?2:1));
            }
        }
    }
    Transport result(int queued,int written,Boolean acknowledged){
        finish();
        return new Transport(queued,written,arrivals.size(),gaps,terminal,fish?acknowledged:null,
                List.copyOf(sent),List.copyOf(arrivals),failure);
    }
    private void finish(){
        try{thread.join(300);}catch(InterruptedException e){Thread.currentThread().interrupt();}
        close();
        try{thread.join(600);}catch(InterruptedException e){Thread.currentThread().interrupt();}
        require(!thread.isAlive(),"本机合成源尚未退出");
    }
    public void close(){
        stopping=true;
        try{server.close();}catch(IOException ignored){}
        var connection=client;
        if(connection!=null)try{connection.close();}catch(IOException ignored){}
        thread.interrupt();
    }
}
