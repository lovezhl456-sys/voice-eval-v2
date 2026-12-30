package cn.voicelab.jobs.probe;

import cn.voicelab.common.*;
import cn.voicelab.library.probe.ProbeFlows;
import cn.voicelab.evaluation.fixed.FixedPlayback;
import org.slf4j.*;
import org.springframework.stereotype.Component;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

/** 由 Dispatcher 持有原实例锁直至拆线与归档结束，跨线程只交付进度摘要和终态。 */
@Component
public class ProbeWorker {
    private static final Logger LOG=LoggerFactory.getLogger(ProbeWorker.class);
    private final ProbeQueue queue;
    private final ProbeFlows flows;
    private final ProbeArchive archive;
    private final ProbeTracks tracks;
    public ProbeWorker(ProbeQueue queue,ProbeFlows flows,ProbeArchive archive,ProbeTracks tracks){
        this.queue=queue;this.flows=flows;this.archive=archive;this.tracks=tracks;
    }
    public boolean dispatch(BooleanSupplier lost){
        queue.recover();
        var w=queue.claim();
        if(w==null)return false;
        try{
            var c=w.binding().choice();
            var loaded=flows.load(c.flowId(),c.flowRevision());
            var playback=new FixedPlayback(w.binding().route(),loaded,()->{
                if(lost.getAsBoolean())throw new Problem("已失去执行锁，未拨出");
                queue.sendRight(w);
            });
            var work=new FutureTask<>(playback::execute);
            var media=Thread.ofPlatform().name("voice-fixed-media").start(work);
            try{
                int cycle=0;
                for(;;){
                    try{
                        var result=work.get(90,TimeUnit.MILLISECONDS);
                        if(playback.progress().dialMs()==null){
                            queue.release(w,"未发出，已撤销");
                            return true;
                        }
                        archive.update(w,playback.progress(),playback.drain());
                        archive.finish(w,result);
                        archive.ready(w,tracks.archive(w.callId(),result));
                        return true;
                    }catch(TimeoutException next){
                        if(lost.getAsBoolean()||queue.stopped(w))playback.stopNow();
                        var p=playback.progress();
                        if(p.dialMs()!=null&&cycle++%3==0)archive.update(w,p,playback.drain());
                    }
                }
            }finally{
                playback.stopNow();
                boolean interrupted=false;
                while(media.isAlive())try{media.join();}catch(InterruptedException e){interrupted=true;}
                if(interrupted)Thread.currentThread().interrupt();
            }
        }catch(Exception ex){
            Throwable cause=ex instanceof ExecutionException?ex.getCause():ex;
            LOG.warn("固定拨测中断，类别 {}",cause.getClass().getSimpleName());
            queue.release(w,cause instanceof Problem p?p.getMessage():"执行中断，未发起");
            return false;
        }
    }
}
