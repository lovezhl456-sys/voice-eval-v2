package cn.voicelab.systems;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.*;
import cn.voicelab.control.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static cn.voicelab.common.Problem.require;

// 只给模型指令和声音，题号、标签和预期答案均留在评测端。
final class Realtime implements Session,WebSocket.Listener {
    private final Timeline log;
    private final String strategy;
    private final CompletableFuture<Void> created=new CompletableFuture<>(), ready=new CompletableFuture<>();
    private final StringBuilder incoming = new StringBuilder();
    private final Downlink downlink=new Downlink();
    private final Set<String> cancelled=new HashSet<>();
    private boolean closed, answering;
    private WebSocket socket;
    private final AtomicInteger pending=new AtomicInteger();
    private CompletableFuture<WebSocket> chain;

    static void probe(Target target) {
        try {
            var response=HttpSpeech.CLIENT.send(HttpRequest.newBuilder(URI.create(target.config().answer()+"/health"))
                    .timeout(Duration.ofSeconds(3)).GET().build(),HttpResponse.BodyHandlers.ofString());
            var health=Json.parse(response.body());
            boolean found=false;
            for(var p:health.path("evaluation_policies")) if(p.asText().equals(target.config().model())) found=true;
            require(health.path("ok").asBoolean() && "fish-realtime-mac".equals(health.path("service").asText())
                    && found,"网关未提供该策略，请按目标版本切换模型");
        } catch(Problem p) {throw p;}
        catch(Exception ex){throw new Problem("无法连接所选语音网关，请先启动对应模型并检查地址");}
    }

    Realtime(Target target,Timeline log,String instruction) {
        strategy=target.config().model();
        this.log=log;
        try {
            URI uri=URI.create(target.config().answer().replaceFirst("^http","ws")+"/v1/realtime");
            socket=HttpSpeech.CLIENT.newWebSocketBuilder().connectTimeout(Duration.ofSeconds(4))
                    .buildAsync(uri,this).get(5,TimeUnit.SECONDS);
            chain=CompletableFuture.completedFuture(socket);
            created.get(8,TimeUnit.SECONDS);
            var fmt=Map.of("format",Map.of("type","audio/pcm"));
            send(Map.of("type","session.update","session",Map.of("evaluation_policy",strategy,"instructions",instruction,
                    "audio",Map.of("input",fmt,"output",fmt),"frame_stats",true)));
            ready.get(20,TimeUnit.SECONDS);
            log.add("realtime.ready","已核实策略 "+strategy);
        } catch(Exception e){close();throw new Problem("实时语音握手失败，请核对模型和策略");}
    }

    private void send(Object body) {
        if(pending.incrementAndGet()>50) throw new Problem("上行发送积压超过一秒");
        String msg=Json.write(body);
        chain=chain.thenCompose(s->s.sendText(msg,true)).whenComplete((s,e)->{
            pending.decrementAndGet(); if(e!=null)log.fail("实时上行断开");
        });
    }

    @Override public synchronized CompletionStage<?> onText(WebSocket ws,CharSequence data,boolean last) {
        try {
            require(incoming.length()+data.length()<=1024*1024,"实时消息过大");
            incoming.append(data);
            if(last) {handle(incoming.toString()); incoming.setLength(0);}
        }catch(Exception e){ log.fail("实时服务返回了无效的音频或事件"); }
        ws.request(1);
        return null;
    }

    private void handle(String data) {
        var e=Json.parse(data);
        String id=e.path("response_id").asText(e.path("response").path("id").asText(""));
        switch(e.path("type").asText()){
            case "session.created" -> created.complete(null);
            case "session.updated" -> {
                if(strategy.equals(e.path("session").path("evaluation_policy").asText())) ready.complete(null);
                else ready.completeExceptionally(new Problem("实时服务策略不一致"));
            }
            case "response.created" -> answering=true;
            case "response.output_audio.delta","response.audio.delta" -> {
                if(cancelled.contains(id)) return;
                downlink.audio(e.path("delta").asText(),id);
                answering=true;
            }
            case "response.output_audio_transcript.done","response.audio_transcript.done" -> log.add("answer",e.path("transcript").asText());
            case "response.done" -> {
                answering=false;
                if("cancelled".equals(e.path("response").path("status").asText())) clear(id);
            }
            case "output_audio_buffer.cleared","response.cancelled" -> clear(id);
            case "error" -> {ready.completeExceptionally(new Problem("服务拒绝配置"));log.fail("实时模型报告错误");}
        }
    }
    private void clear(String id) {
        if(!id.isBlank()) cancelled.add(id);
        downlink.clear(); answering=false; log.add("play.clear","实时端要求停播");
    }
    @Override public synchronized short[] tick(short[] pcm) {
        log.check();
        send(Map.of("type","input_audio_buffer.append","audio",Base64.getEncoder().encodeToString(
                Audio.raw(Audio.convert(pcm,16000,24000)))));
        return downlink.frame(log);
    }
    @Override public synchronized boolean busy(){return answering || downlink.available();}
    @Override public synchronized void close(){closed=true;if(socket!=null)socket.abort();}
    @Override public synchronized CompletionStage<?> onClose(WebSocket s,int code,String reason) {
        if(!closed) log.fail("实时连接意外断开");
        return null;
    }
    @Override public void onError(WebSocket s,Throwable e){log.fail("实时通道错误");}
}
