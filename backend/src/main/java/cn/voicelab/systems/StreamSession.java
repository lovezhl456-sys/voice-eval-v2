package cn.voicelab.systems;

import cn.voicelab.audio.Audio;
import cn.voicelab.control.*;
import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import static cn.voicelab.common.Problem.require;

// 兼容工作台公开的 voice-eval/1 有界流式协议。连接、发送及接收均有独立失败边界。
final class StreamSession implements Session {
    private final Socket socket=new Socket();
    private final ArrayBlockingQueue<String> outbound=new ArrayBlockingQueue<>(50);
    private final Timeline log;
    private final ExecutorService workers=Executors.newFixedThreadPool(2, r->{
        Thread t=new Thread(r,"voice-stream");t.setDaemon(true);return t;
    });
    private volatile boolean closing;
    private volatile String terminal;
    private volatile boolean sentFinal;
    private int index;
    private final StreamReplies replies;
    private final StreamEvidence evidence;

    StreamSession(Target t,Timeline log,String instruction){
        this.log=log;
        replies=new StreamReplies(log);
        evidence=new StreamEvidence(log.trace,t);
        try {
            int port=URI.create(t.config().answer()).getPort();
            socket.connect(new InetSocketAddress("127.0.0.1",port),2000);
            socket.setTcpNoDelay(true);socket.setSoTimeout(t.gptLive()?20000:t.gptPhone()?8000:4000);
            var rx=new BufferedInputStream(socket.getInputStream());
            var tx=socket.getOutputStream();
            long setup=System.nanoTime();
            write(tx,Json.write(Map.of("type","open","protocol","voice-eval/1","version",t.revision(),
                    "rate",24000,"role_name",t.config().model(),"instruction",instruction,"usd_limit",t.config().reserve())));
            JsonNode ready=line(rx);
            require("ready".equals(ready.path("type").asText()) && "voice-eval/1".equals(ready.path("protocol").asText())
                    && t.revision().equals(ready.path("version").asText()),"流式端未确认版本或协议");
            log.trace.elapsed("setup","ready","stream",System.nanoTime()-setup);
            log.add("stream.ready","流式系统已确认协议和版本");
            socket.setSoTimeout(1000);
            workers.execute(()->sendAll(tx));
            workers.execute(()->receiveAll(rx));
        }catch(Exception e){
            finish();
            throw e instanceof Problem p?p:new Problem("流式适配端未就绪，请检查版本和监听端口");
        }
    }

    private void sendAll(OutputStream tx){
        try{
            while(true){
                String data=outbound.take();
                // 空串只唤醒等待者。正常采集的最后一拍也要先交给原写线程。
                if(!data.isEmpty()){
                    write(tx,data);
                    if(log.observer!=null)log.observer.sent();
                }
                String end=terminal;
                if(end!=null&&outbound.isEmpty()){
                    write(tx,end);
                    sentFinal=true;
                    return;
                }
            }
        }catch(Exception ex){if(!closing&&!captured())log.fail("无法发送流式录音");}
    }

    private void receiveAll(InputStream rx){
        try{
            while(!closing){
                try{handle(line(rx));}catch(SocketTimeoutException ex){/* 对端静默期间允许继续等候 */}
            }
        }catch(Exception ex){if(!closing&&!captured())log.fail("流式服务中断或返回不合规事件");}
    }

    private static void write(OutputStream tx,String data)throws IOException{
        tx.write((data+"\n").getBytes(StandardCharsets.UTF_8));tx.flush();
    }

    private static JsonNode line(InputStream rx)throws IOException{
        var buffer=new ByteArrayOutputStream();
        while(buffer.size()<128*1024) {
            int c;
            try{c=rx.read();}
            catch(SocketTimeoutException ex){
                if(buffer.size()!=0)throw new IOException("不完整的事件");throw ex;
            }
            if(c==-1)throw new EOFException();
            if(c=='\n')return Json.parse(buffer.toString(StandardCharsets.UTF_8));
            buffer.write(c);
        }
        throw new IOException("流式包过长");
    }

    private boolean captured(){return log.trace.playout()!=null&&log.trace.playout().frozen();}
    private synchronized void handle(JsonNode event){
        if(captured())return;
        String type=event.path("type").asText();
        switch(type){
            case "usage" -> {
                if(event.path("usd").isNumber()&&event.path("usd").asDouble()>=0)log.add("usage","报告增量 $"+event.path("usd").decimalValue().toPlainString());
                return;
            }
            case "trace" -> {evidence.accept(event);return;}
            case "resource","timing" -> {return;}
            case "asr.partial","asr.final" -> {
                var fragment=event.path("text");
                boolean complete=type.equals("asr.final");
                if(fragment.isTextual()&&!fragment.textValue().isBlank())log.trace.recognition(complete);
                if(complete)log.add("asr.final",fragment.asText());
                return;
            }
            case "error" -> throw new Problem("被测服务报告错误");
            default -> {
                if(log.observer==null)replies.accept(event);
                else{
                    boolean accepted=false;
                    try{replies.accept(event);accepted=true;}
                    finally{log.observer.message(event,1,accepted);}
                }
            }
        }
    }

    @Override public short[] tick(short[] pcm){
        log.check();
        String audio=Base64.getEncoder().encodeToString(Audio.raw(Audio.convert(pcm,16000,24000)));
        require(outbound.offer(Json.write(Map.of("type","input.audio","index",index++,"pcm",audio))),"流式上行积压");
        if(log.observer!=null)log.observer.queued();
        synchronized(this){return replies.frame();}
    }
    @Override public synchronized boolean busy(){return replies.busy();}
    private void finish(){
        closing=true;workers.shutdownNow();try{socket.close();}catch(IOException ignored){}
    }
    @Override public void close(){
        var meter=log.trace.playout();
        var last=meter==null?null:meter.snapshot();
        boolean recorded=last!=null&&!"STOPPED".equals(last.cause())&&!"ERROR".equals(last.cause());
        if(!recorded)outbound.clear();
        closing=true;
        terminal=Json.write(Map.of("type",busy()?"stop":"close"));
        // 满队列意味着写线程已有工作，不为收尾额外阻塞或另送媒体帧。
        outbound.offer("");
        workers.shutdown();
        try{workers.awaitTermination(150,TimeUnit.MILLISECONDS);}catch(InterruptedException e){Thread.currentThread().interrupt();}
        finish();
        if(recorded&&!sentFinal)log.add("stream.release","收尾时未确认本机完成全部上行写入");
    }
}
