package cn.voicelab.systems;

import cn.voicelab.common.*;
import cn.voicelab.control.Timeline;
import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import static cn.voicelab.common.Problem.require;

// 状态检查发生在通话时钟启动之前。等待期间不建立模型会话，不投递音频。
final class RealtimeStatus {
    private static final Duration BUDGET=Duration.ofSeconds(60);
    private RealtimeStatus(){}

    static boolean confirmsPolicy(String strategy,JsonNode message,boolean handshake){
        if(handshake&&!strategy.equals(message.path("evaluation_policy").asText()))return false;
        boolean focus="gated_focus".equals(strategy);
        if(!focus&&!"gated_resume".equals(strategy))return true;
        return "resume_v2".equals(message.path("resume_guard").asText())
                && "atd_yield_v1".equals(message.path(handshake?"interruption":"atd_yield").asText())
                && (!focus||"focus_v1".equals(message.path("focus_guard").asText()));
    }

    static JsonNode probe(Target target){
        return probe(target,()->false);
    }
    private static JsonNode probe(Target target,BooleanSupplier stopped){
        try{
            var pending=HttpSpeech.CLIENT.sendAsync(HttpRequest.newBuilder(URI.create(target.config().answer()+"/health"))
                    .timeout(Duration.ofSeconds(3)).GET().build(),HttpResponse.BodyHandlers.ofString());
            var response=await(pending,3,stopped);
            require(response.statusCode()==200,"本机语音网关未就绪，请核对服务状态");
            JsonNode health=Json.parse(response.body());
            boolean supported=false;
            for(var p:health.path("evaluation_policies"))if(p.asText().equals(target.config().model()))supported=true;
            require(health.path("ok").asBoolean() && "fish-realtime-mac".equals(health.path("service").asText())
                    && supported,"网关未提供该策略，请按目标版本切换模型");
            require(confirmsPolicy(target.config().model(),health,false),"gated_focus".equals(target.config().model())
                    ?"网关没有确认整句复核、续说保护与让话版本，请核对网关和模型"
                    :"网关没有确认续说保护与让话版本，请核对网关和模型");
            return health;
        }catch(Problem|CancellationException p){throw p;}
        catch(InterruptedException ex){Thread.currentThread().interrupt();throw new CancellationException();}
        catch(Exception ex){throw new Problem("无法连接所选语音网关，请先启动对应模型并检查地址");}
    }
    static <T>T await(CompletableFuture<T> pending,int seconds,BooleanSupplier stopped)
            throws InterruptedException,ExecutionException,TimeoutException{
        long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(seconds);
        try{
            while(true){
                if(stopped.getAsBoolean())throw new CancellationException();
                long left=deadline-System.nanoTime();
                if(left<=0)throw new TimeoutException();
                try{return pending.get(Math.min(TimeUnit.MILLISECONDS.toNanos(100),left),TimeUnit.NANOSECONDS);}
                catch(TimeoutException ignored){}
            }
        }finally{if(!pending.isDone())pending.cancel(true);}
    }
    private static boolean active(JsonNode part){
        return part.path("sessions").asInt()>0 || part.path("generations").asInt()>0;
    }
    static boolean busy(JsonNode health){
        return active(health) || active(health.path("engine")) || active(health.path("atd"));
    }
    static void awaitFree(Target target,Timeline log,BooleanSupplier stopped){
        awaitFree(target,log,stopped,BUDGET);
    }
    static void awaitFree(Target target,Timeline log,BooleanSupplier stopped,Duration budget){
        long begin=System.nanoTime(),nextUpdate=0;
        boolean waiting=false;
        int quiet=0;
        while(true){
            if(stopped.getAsBoolean())throw new CancellationException();
            var health=probe(target,stopped);
            long elapsed=System.nanoTime()-begin;
            if(stopped.getAsBoolean())throw new CancellationException();
            if(elapsed>=budget.toNanos()&&(waiting||busy(health))){
                log.preparing("");
                log.add("realtime.unsent","本机仍忙，未开始会话，等待 "+TimeUnit.NANOSECONDS.toMillis(elapsed)+" ms");
                throw new Problem("本机模型等待超时，当前录音尚未发送，请在空闲后补跑");
            }
            if(!busy(health)){
                if(!waiting)return;
                if(++quiet==2){
                    log.preparing("");
                    log.trace.elapsed("setup","idle","local",elapsed);
                    log.add("realtime.idle","上通已释放，通话前等待 "+TimeUnit.NANOSECONDS.toMillis(elapsed)+" ms");
                    return;
                }
            }else{
                waiting=true;quiet=0;
            }
            if(elapsed>=nextUpdate){
                log.preparing("正在等待本机语音模型空闲 · "+TimeUnit.NANOSECONDS.toSeconds(elapsed)+
                        " 秒 / 最长 "+budget.toSeconds()+" 秒，本题尚未送音");
                nextUpdate=elapsed+TimeUnit.SECONDS.toNanos(1);
            }
            // 短暂收尾快速响应。长等待减少查询，仍每 120 ms 检查停止信号。
            int ticks=quiet>0?1:elapsed<TimeUnit.SECONDS.toNanos(2)?1:elapsed<TimeUnit.SECONDS.toNanos(8)?2:4;
            try{
                for(int i=0;i<ticks;i++){
                    if(stopped.getAsBoolean())throw new CancellationException();
                    Thread.sleep(120);
                }
            }
            catch(InterruptedException ex){Thread.currentThread().interrupt();throw new CancellationException();}
        }
    }
}
