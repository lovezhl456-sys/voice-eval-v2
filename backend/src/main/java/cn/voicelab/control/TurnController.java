package cn.voicelab.control;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Problem;

import java.util.*;
import java.util.concurrent.*;
import static cn.voicelab.audio.Audio.*;

// 单通的状态只在媒体线程修改。识别和合成允许阻塞，但被取消的代次不能重新入队。
public final class TurnController implements Session {
    public record Settings(int silenceMs,int interruptMs,int threshold,int latencyMs) {}
    private final Settings config;
    private final Timeline timeline;
    private final boolean whole;
    private final Speech service;
    private String instruction;
    @Override public void directive(String next){this.instruction=next;}
    private final ExecutorService io = Executors.newFixedThreadPool(2,r->{
        Thread t=new Thread(r,"voice-inference");t.setDaemon(true);return t;
    });
    private final Audio.Track input = new Audio.Track();
    private final List<Speech.Message> history=new ArrayList<>();
    private final Queue<Step> ready=new ConcurrentLinkedQueue<>();
    private TraceLog.Generation replyTrace;
    private record Step(int generation, TraceLog.Generation owner, String kind, String text, Speech.Reply reply) {}
    private volatile Future<?> pending;
    private volatile Speech.Reply output;
    private int silence, voiced, offset, generation, due, deadline, turns;
    private volatile boolean hearing;
    private boolean interrupted, closed;

    public TurnController(Settings config,Timeline timeline,Speech service,String instruction) {
        this(config,timeline,service,instruction,false);
    }

    public TurnController(Settings config, Timeline timeline,Speech service,String instruction,boolean whole) {
        this.config=config;this.timeline=timeline;this.service=service;this.instruction=instruction;this.whole=whole;
    }

    @Override public short[] tick(short[] frame) {
        if(closed) throw new Problem("通话已结束");
        if(!whole) accept(frame);
        else if(turns==0)input.append(frame);
        return nextFrame();
    }

    @Override public void endOfInput() {
        if(whole && turns==0)start();
    }

    private void accept(short[] frame) {
        boolean loud = level(frame)>=config.threshold();
        if(loud) {
            if(!hearing) {
                hearing=true;
                interrupted=false;
                timeline.add("voice.start","检测到客户发声");
            }
            silence=0;
            voiced+=FRAME_MS;
            if (!interrupted && (pending!=null || output!=null) && voiced>=config.interruptMs()) {
                interrupted=true;
                cancelReply();
                timeline.add("play.clear","确认插话，取消推理并清空旧声音");
            }
        } else if(hearing) silence+=FRAME_MS;

        if(hearing) {
            input.append(frame);
            if(input.millis()>120000) throw new Problem("单轮语音超过 120 秒");
            if(silence>=config.silenceMs()) {
                if(voiced>=40 && (interrupted || (pending==null && output==null))) start();
                else timeline.add("voice.short","短音未触发新一轮");
                hearing=false; voiced=0; silence=0; input.reset();
            }
        }
    }

    private short[] nextFrame() {
        Step step;
        while((step=ready.poll())!=null) {
            if(step.generation()!=generation){
                timeline.trace.late(step.owner(),"response","controller");
                continue;
            }
            if(step.kind().equals("error")) throw new Problem(step.text());
            timeline.add(step.kind(),step.text());
            if(step.reply()!=null) {
                timeline.trace.media(replyTrace,"response","ready","controller");
                output=step.reply(); pending=null; offset=0;
                due=timeline.now()+config.latencyMs();
            }
        }
        if(pending!=null && timeline.now()>deadline) throw new Problem("单轮推理超过 45 秒");
        if(output==null || timeline.now()<due || (hearing && !interrupted && offset==0)) return new short[SAMPLES];
        if(offset==0){
            timeline.trace.media(replyTrace,"playback","start","controller");
            timeline.add("play.start","开始投递回答");
        }
        short[] y=frame(output.voice(),offset);
        timeline.playout(replyTrace,y);
        offset+=SAMPLES;
        if(offset>=output.voice().length) {
            if(!output.heard().isBlank()) history.add(new Speech.Message("user",output.heard()));
            if(!output.text().isBlank()) history.add(new Speech.Message("assistant",output.text()));
            while(history.size()>16) history.remove(0);
            timeline.add("play.end","回答已播完");
            timeline.trace.media(replyTrace,"playback","end","controller");
            output=null;
        }
        return y;
    }

    private void start() {
        if(++turns>24) throw new Problem("单通超过 24 个话轮");
        var pcm = Arrays.copyOf(input.samples(),(input.millis()-silence)*16);
        int id=++generation;
        var owner=timeline.trace.next();
        replyTrace=owner;
        if(!whole)timeline.trace.media(owner,"vad","detected","controller");
        timeline.trace.media(owner,"response","start","controller");
        var previous=List.copyOf(history);
        String currentInstruction=instruction;
        deadline=timeline.now()+45000;
        timeline.add("turn.end","确认句末，话轮 "+turns);
        pending=io.submit(()->{
            try {
                var reply=timeline.trace.within(owner,()->service.respond(pcm,previous,currentInstruction,
                        e->ready.add(new Step(id,owner,e.type(),e.text(),null))));
                if(reply.voice().length==0 || reply.voice().length>RATE*120)
                    throw new Problem("合成音频为空或超长");
                ready.add(new Step(id,owner,"audio.ready","回答音频就绪",reply));
            } catch(InterruptedException e) {
                Thread.currentThread().interrupt();
            } catch(Exception ex) {
                ready.add(new Step(id,owner,"error",ex instanceof Problem?ex.getMessage():"语音服务连接失败或超时",null));
            }
        });
    }

    private void cancelReply() {
        if(pending!=null||output!=null)timeline.trace.cancel(replyTrace,"controller");
        generation++;
        if(pending!=null) pending.cancel(true);
        pending=null; output=null; offset=0;
    }
    @Override public boolean busy() {return hearing || pending!=null || output!=null;}
    @Override public void close() {closed=true; cancelReply(); io.shutdownNow();}
}
