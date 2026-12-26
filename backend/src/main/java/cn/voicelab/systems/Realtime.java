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
import java.util.function.BooleanSupplier;
import static cn.voicelab.common.Problem.require;

// 只给模型指令和声音，题号、标签和预期答案均留在评测端。
final class Realtime implements Session,WebSocket.Listener {
    private final Timeline log;
    private final RealtimeEvidence evidence;
    private final ResponseTrace trace;
    private final String strategy;
    private final CompletableFuture<Void> created=new CompletableFuture<>(), ready=new CompletableFuture<>();
    private final CompletableFuture<Void> ended=new CompletableFuture<>();
    private final StringBuilder incoming = new StringBuilder();
    private final Downlink downlink=new Downlink();
    private final Set<String> cancelled=new HashSet<>();
    private volatile boolean closed;
    private boolean answering;
    private WebSocket socket;
    private final AtomicInteger pending=new AtomicInteger();
    private CompletableFuture<WebSocket> chain;

    Realtime(Target target,Timeline log,String instruction,BooleanSupplier stopped) {
        strategy=target.config().model();
        this.log=log;
        evidence=new RealtimeEvidence(log);
        trace=new ResponseTrace(log.trace,"gateway");
        try {
            URI uri=URI.create(target.config().answer().replaceFirst("^http","ws")+"/v1/realtime");
            socket=RealtimeStatus.await(HttpSpeech.CLIENT.newWebSocketBuilder().connectTimeout(Duration.ofSeconds(4))
                    .buildAsync(uri,this),5,stopped);
            chain=CompletableFuture.completedFuture(socket);
            RealtimeStatus.await(created,8,stopped);
            var fmt=Map.of("format",Map.of("type","audio/pcm"));
            long prepare=System.nanoTime();
            send(Map.of("type","session.update","session",Map.of("evaluation_policy",strategy,"instructions",instruction,
                    "audio",Map.of("input",fmt,"output",fmt),"frame_stats",true)));
            RealtimeStatus.await(ready,20,stopped);
            long elapsed=System.nanoTime()-prepare;
            log.trace.elapsed("setup","ready","gateway",elapsed);
            log.add("realtime.setup","会话设置到就绪 "+TimeUnit.NANOSECONDS.toMillis(elapsed)+" ms，尚未送入客户声音");
            log.add("realtime.ready","已核实策略 "+strategy);
        } catch(Exception e){
            close();
            if(e instanceof CancellationException cancelled)throw cancelled;
            if(e instanceof InterruptedException){Thread.currentThread().interrupt();throw new CancellationException();}
            throw new Problem("实时语音握手失败，未送音，请核对模型状态与策略");
        }
    }

    @Override public synchronized void onOpen(WebSocket ws){
        if(closed){ws.abort();return;}
        socket=ws;
        ws.request(1);
    }
    private void send(Object body) {
        if(pending.incrementAndGet()>50) throw new Problem("上行发送积压超过一秒");
        String msg=Json.write(body);
        chain=chain.thenCompose(s->s.sendText(msg,true)).whenComplete((s,e)->{
            pending.decrementAndGet(); if(e!=null)evidence.failOnce("实时上行断开");
        });
    }

    @Override public synchronized CompletionStage<?> onText(WebSocket ws,CharSequence data,boolean last) {
        if(closed){ws.request(1);return null;}
        try {
            require(incoming.length()+data.length()<=1024*1024,"实时消息过大");
            incoming.append(data);
            if(last) {handle(incoming.toString()); incoming.setLength(0);}
        }catch(Exception e){ evidence.failOnce("实时服务返回了无效的音频或事件"); }
        ws.request(1);
        return null;
    }

    private void handle(String data) {
        var e=Json.parse(data);
        evidence.note(e);
        String id=e.path("response_id").asText(e.path("response").path("id").asText(""));
        switch(e.path("type").asText()){
            case "session.created" -> created.complete(null);
            case "session.updated" -> {
                if(RealtimeStatus.confirmsPolicy(strategy,e.path("session"),true)) ready.complete(null);
                else ready.completeExceptionally(new Problem("实时服务策略不一致"));
            }
            case "response.created" -> {trace.start(id);answering=true;}
            case "response.text.delta","response.output_text.delta" -> {
                if(e.path("delta").isTextual())trace.text(id,e.path("delta").textValue());
            }
            case "response.output_audio.delta","response.audio.delta" -> {
                if(cancelled.contains(id)){trace.audio(id);return;}
                downlink.audio(e.path("delta").asText(),id,trace);
                if(downlink.available())evidence.received();
                answering=true;
            }
            case "response.output_audio_transcript.done","response.audio_transcript.done" -> log.add("answer",e.path("transcript").asText());
            case "response.done" -> {
                answering=false;
                if("cancelled".equals(e.path("response").path("status").asText())) clear(id);
                else trace.done(id);
            }
            case "output_audio_buffer.cleared","response.cancelled" -> clear(id);
            case "error" -> fail(evidence.modelFailure(e));
        }
    }
    private void clear(String id) {
        if(!id.isBlank() && !cancelled.add(id))return;
        trace.cancel(id);
        downlink.clear(); answering=false; log.add("play.clear","实时端要求停播");
    }
    @Override public synchronized short[] tick(short[] pcm) {
        log.check();
        send(Map.of("type","input_audio_buffer.append","audio",Base64.getEncoder().encodeToString(
                Audio.raw(Audio.convert(pcm,16000,24000)))));
        return downlink.frame(log);
    }
    @Override public synchronized boolean busy(){return answering || downlink.available();}
    private void fail(String notice){
        evidence.failOnce(notice);
        var p=new Problem(notice);
        created.completeExceptionally(p);
        ready.completeExceptionally(p);
    }
    @Override public void close(){
        WebSocket ws;
        CompletableFuture<WebSocket> sent;
        synchronized(this){
            if(closed)return;
            closed=true;ws=socket;sent=chain;
            evidence.finish();
        }
        if(ws==null)return;
        if(!ready.isDone()||ready.isCompletedExceptionally()){ws.abort();return;}
        // 先发完帧，再请网关结束会话。等待时不持有监听器锁，不把收尾的声音写入测量窗口。
        try{
            sent.get(1200,TimeUnit.MILLISECONDS);
        }catch(InterruptedException ex){
            ws.abort();Thread.currentThread().interrupt();throw new CancellationException();
        }catch(Exception ex){
            evidence.failOnce("实时上行未完成，不能确认全部音频送达");ws.abort();return;
        }
        try{
            ws.sendText(Json.write(Map.of("type","session.end")),true).get(500,TimeUnit.MILLISECONDS);
            ended.get(1600,TimeUnit.MILLISECONDS);
            log.add("realtime.ended","网关已结束会话");
        }catch(InterruptedException ex){
            ws.abort();Thread.currentThread().interrupt();throw new CancellationException();
        }catch(Exception ex){
            ws.abort();
            log.add("realtime.release","已送完音频，未收到正常关闭确认，下通先检查网关空闲状态");
        }
    }
    @Override public synchronized CompletionStage<?> onClose(WebSocket s,int code,String reason) {
        if(!closed)fail("实时连接意外断开");
        if(code==WebSocket.NORMAL_CLOSURE)ended.complete(null);
        else ended.completeExceptionally(new Problem("实时连接非正常关闭"));
        return null;
    }
    @Override public void onError(WebSocket s,Throwable e){
        if(!closed)fail("实时通道错误");
        ended.completeExceptionally(e);
    }
}
