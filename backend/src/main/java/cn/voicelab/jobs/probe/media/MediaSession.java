package cn.voicelab.jobs.probe.media;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Problem;
import cn.voicelab.evaluation.fixed.FixedPlayback.*;
import cn.voicelab.library.probe.ProbeFlows.Loaded;
import cn.voicelab.systems.probe.OutboundRoute;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import static cn.voicelab.jobs.probe.media.MediaPipe.*;

/** 任务所有权与最后授权始终留在父进程。子进程故障不可换时钟重试。 */
public final class MediaSession {
    private final Job job;
    private final short[] pcm;
    private final Runnable before;
    private final List<Signal> events=new ArrayList<>();
    private volatile Progress progress;
    private boolean stopped;
    private DataOutputStream control;

    public MediaSession(OutboundRoute route,Loaded loaded,Runnable before){
        job=new Job(ProcessHandle.current().pid(),route,loaded.version());
        pcm=loaded.pcm();
        this.before=before;
        progress=new Progress("PREPARING",null,null,null,0,loaded.version().manifest().frames(),
                null,null,null,System.currentTimeMillis());
    }
    public Progress progress(){return progress;}
    public synchronized List<Signal> drain(){
        var batch=List.copyOf(events);
        events.clear();
        return batch;
    }
    public synchronized void stopNow(){
        if(stopped)return;
        stopped=true;
        if(control!=null)try{control.writeByte(STOP);control.flush();}
        catch(IOException closed){ /* 由读端核对终态 */ }
    }
    private synchronized void grant(DataOutputStream out)throws IOException{
        if(stopped||control!=null)throw new Problem("媒体执行已撤销");
        before.run();
        control=out;
        out.writeByte(ALLOW);
        out.flush();
    }
    private synchronized void accept(Update update){
        progress=update.progress();
        events.addAll(update.events());
    }

    private static Process start()throws IOException{
        var java=Path.of(System.getProperty("java.home"),"bin","java");
        var jar=Path.of(System.getProperty("java.class.path")).toRealPath();
        if(!Files.isRegularFile(jar)||!jar.toString().endsWith(".jar"))
            throw new Problem("固定拨测须使用独立运行包");
        var builder=new ProcessBuilder(java.toString(),"-Xms160m","-Xmx256m","-XX:+UseSerialGC",
                "-XX:NewSize=96m","-XX:MaxNewSize=96m","-XX:MetaspaceSize=48m","-XX:TieredStopAtLevel=1",
                "-Dvoice.probe.javaClock="+Boolean.getBoolean("voice.probe.javaClock"),
                Boolean.getBoolean("voice.probe.mediaTrace")?"-Xlog:gc,safepoint:stderr:utctime,pid,tags":"-Xlog:all=warning:stderr",
                "-jar",jar.toString(),"--fixed-media-child");
        builder.environment().clear();
        return builder.redirectError(ProcessBuilder.Redirect.INHERIT).start();
    }

    public Result execute()throws IOException,InterruptedException{
        Process child=start();
        var watchdog=Thread.ofVirtual().start(()->{
            try{if(!child.waitFor(5,TimeUnit.MINUTES))child.destroyForcibly();}
            catch(InterruptedException done){Thread.currentThread().interrupt();}
        });
        try(var in=new DataInputStream(new BufferedInputStream(child.getInputStream()));
            var out=new DataOutputStream(new BufferedOutputStream(child.getOutputStream()))){
            write(out,job);
            packet(out,Audio.raw(pcm));
            out.flush();
            for(;;){
                switch(in.read()){
                    case READY -> grant(out);
                    case UPDATE -> accept(read(in,Update.class));
                    case FINAL -> {return result(in);}
                    case ERROR -> throw new Problem(in.readUTF());
                    default -> throw new IOException("未取得媒体终态");
                }
            }
        }finally{
            watchdog.interrupt();
            synchronized(this){control=null;}
            try{
                if(!child.waitFor(2,TimeUnit.SECONDS))child.destroyForcibly().waitFor();
            }catch(InterruptedException ex){
                child.destroyForcibly().waitFor();
                throw ex;
            }
        }
    }
}
