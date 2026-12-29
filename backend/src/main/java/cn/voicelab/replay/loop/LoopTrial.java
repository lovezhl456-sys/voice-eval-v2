package cn.voicelab.replay.loop;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.control.Clock;
import cn.voicelab.control.Session;
import cn.voicelab.control.Timeline;
import cn.voicelab.evaluation.ControlledPlayback;
import cn.voicelab.replay.engine.*;
import cn.voicelab.replay.model.Scene;
import cn.voicelab.replay.model.Scenes;
import cn.voicelab.replay.model.Signals;
import cn.voicelab.systems.Connections;
import java.io.IOException;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import static cn.voicelab.common.Problem.require;

/** 实时入口只允许当前 JVM 生成的端口和声音。握手失败不创建零音频的伪成功样本。 */
public final class LoopTrial {
    private LoopTrial(){}
    public static Trial run(Scene scene,BooleanSupplier cancelled,int limit)throws IOException{
        var plan=Scenes.plan(scene);
        require(plan.loopRestrictions().isEmpty(),String.join("、",plan.loopRestrictions()));
        var input=Wire.prepare(scene.protocol(),plan.actual());
        var observer=new Journal(input,true,limit);
        var log=new Timeline(s->{},observer);
        log.trace.observe("direct");
        log.trace.measurePlayout(PlayoutMeter.Transport.valueOf(scene.protocol().name()));
        observer.attach(log.trace.playout());
        var sample=Signals.sample(scene);
        var voice=Signals.caller(scene);
        try(var source=new LoopSource(scene.protocol(),input,cancelled)){
            Session session;
            try{
                session=new Connections().open(source.target(),log,"",cancelled);
            }catch(CancellationException cancelledNow){throw cancelledNow;}
            catch(RuntimeException failure){
                var empty=new short[0];
                var ack=source.result(0,observer.uplink(),false);
                return new Trial(observer.finish(plan,null,empty,ack,"HANDSHAKE"),empty,empty);
            }
            var run=ControlledPlayback.run(sample,voice,scene.rules(),log,session,new Clock(),cancelled);
            var observation=run.observation();
            boolean confirmed=observation.events().stream().anyMatch(e->e.type().equals("realtime.ended"));
            var ack=source.result(observer.upQueued(),observer.uplink(),confirmed);
            var snapshot=log.trace.playout().snapshot();
            String error=ack.failure();
            if(snapshot!=null&&snapshot.invalidPackets()>0)error="MALFORMED";
            else if(snapshot!=null&&snapshot.rejectedSamples()>0)error="CAPACITY";
            else if(error.isEmpty()&&!observation.error().isEmpty())error="PROTOCOL";
            return new Trial(observer.finish(plan,observation,run.assistant(),ack,error),run.caller(),run.assistant());
        }
    }
}
