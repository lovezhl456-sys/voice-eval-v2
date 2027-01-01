package cn.voicelab.jobs.probe.media;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.*;
import cn.voicelab.evaluation.fixed.FixedPlayback;
import cn.voicelab.library.probe.ProbeFlows.Loaded;
import java.io.*;
import java.util.concurrent.*;
import static cn.voicelab.jobs.probe.media.MediaPipe.*;

/** 只执行一通。无应用上下文、外部控制端口、数据库和任务队列。 */
public final class MediaChild {
    private MediaChild(){}
    public static void run(){
        var in=new DataInputStream(new BufferedInputStream(System.in));
        var out=new DataOutputStream(new BufferedOutputStream(System.out));
        try{
            var job=read(in,Job.class);
            var raw=packet(in,MAX_PCM);
            var manifest=job.version().manifest();
            if(ProcessHandle.current().parent().orElseThrow().pid()!=job.parent()||
                    raw.length!=manifest.frames()*640||!Json.hash(raw).equals(manifest.pcmHash()))
                throw new IOException("媒体输入不符");
            var permit=new CompletableFuture<Boolean>();
            var playback=new FixedPlayback(job.route(),new Loaded(job.version(),Audio.unpack(raw)),()->{
                try{
                    out.writeByte(READY);
                    out.flush();
                    if(!permit.get(15,TimeUnit.SECONDS))throw new Problem("未获得执行权");
                }catch(InterruptedException ex){
                    Thread.currentThread().interrupt();
                    throw new Problem("媒体执行已撤销");
                }catch(IOException|ExecutionException|TimeoutException ex){
                    throw new Problem("未获得执行权");
                }
            });
            // 独立读控制管道，父进程退出、显式停止及管道故障都能立即撤销，不等下一轮进度。
            Thread.ofPlatform().daemon().name("media-stop").start(()->{
                try{
                    if(in.read()==ALLOW){
                        permit.complete(true);
                        in.read();
                    }
                }catch(IOException disconnected){ /* 管道关闭即撤销 */ }
                finally{
                    playback.stopNow();
                    permit.complete(false);
                }
            });
            // 在申请发送权前完成进度序列化器的初始化。
            Json.write(new Update(playback.progress(),java.util.List.of()));
            var task=new FutureTask<>(playback::execute);
            Thread.ofPlatform().name("voice-fixed-media").start(task);
            for(;;){
                try{
                    var result=task.get(90,TimeUnit.MILLISECONDS);
                    update(out,playback);
                    finish(out,result);
                    return;
                }catch(TimeoutException tick){
                    if(playback.progress().dialMs()==null)continue;
                    update(out,playback);
                }
            }
        }catch(Exception failure){
            try{
                out.writeByte(ERROR);
                out.writeUTF(failure instanceof ExecutionException&&failure.getCause() instanceof Problem p?
                        p.getMessage():"媒体进程中断");
                out.flush();
            }catch(IOException ignored){ /* 父进程已关闭 */ }
        }
    }
    private static void update(DataOutputStream out,FixedPlayback playback)throws IOException{
        out.writeByte(UPDATE);
        write(out,new Update(playback.progress(),playback.drain()));
        out.flush();
    }
}
