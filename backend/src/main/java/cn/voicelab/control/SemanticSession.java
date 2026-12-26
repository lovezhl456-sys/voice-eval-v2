package cn.voicelab.control;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Problem;
import java.util.*;
import java.util.concurrent.*;
import static cn.voicelab.audio.Audio.*;

// 媒体线程只读已完成的结果。撤回时移除对旧异步请求的引用，迟到的音频不再进入播放器。
public final class SemanticSession implements Session {
    private final Recognition engine;
    private final TurnController.Settings cfg;
    private final Timeline log;
    private String instruction;
    private final boolean prefetch;
    private final ExecutorService pool=Executors.newFixedThreadPool(3,r->{
        Thread t=new Thread(r,"semantic-turn");t.setDaemon(true);return t;
    });
    private final List<Speech.Message> history=new ArrayList<>();
    private final Audio.Track track=new Audio.Track();
    private final Queue<short[]> playout=new ArrayDeque<>();
    private TraceLog.Generation listening,replyTrace;
    private Future<Recognition.Segment> detection;
    private Future<String> response;
    private Future<short[]> first,rest;
    private String heard="",answer="";
    private int voice,silence,offset,due,deadline,turns;
    private boolean paused,confirmed,interrupting,closed,started,weak;
    public SemanticSession(Recognition engine,TurnController.Settings cfg,Timeline log,String instruction,boolean prefetch){
        this.engine=engine;this.cfg=cfg;this.log=log;this.instruction=instruction;this.prefetch=prefetch;
    }
    public void directive(String next){instruction=next;}
    public boolean busy(){return voice>0 || answering();}
    private boolean answering(){return response!=null||first!=null||rest!=null||!playout.isEmpty();}
    private static <T> T result(Future<T> future){
        try{return future.get();}
        catch(InterruptedException ex){Thread.currentThread().interrupt();throw new CancellationException();}
        catch(ExecutionException ex){throw ex.getCause() instanceof Problem p?p:new Problem("语音级联未返回有效结果");}
    }
    private void discard(){
        if(answering())log.trace.cancel(replyTrace,"controller");
        for(Future<?> task:new Future<?>[]{first,rest,response})if(task!=null)task.cancel(true);
        first=rest=null;response=null;playout.clear();offset=0;started=false;
        confirmed=false;heard="";answer="";
    }
    private void clearInput(){
        if(detection!=null){
            if(!detection.isDone()&&listening!=null&&listening!=replyTrace)log.trace.cancel(listening,"controller");
            detection.cancel(true);
        }
        listening=null;
        detection=null;voice=silence=0;paused=weak=interrupting=false;track.reset();
    }
    private void receive(short[] frame){
        int volume=level(frame);
        boolean low=volume>=Math.max(12,cfg.threshold()/2)&&volume<cfg.threshold();
        boolean audible=volume>=cfg.threshold() || (low&&(answering()||voice>0));
        if(audible){
            if(detection!=null){
                log.trace.cancel(listening,"controller");
                detection.cancel(true);detection=null;
                listening=null;
                if(!confirmed&&answering()&&!interrupting){discard();log.add("draft.cancel","检测到续说，撤回提前请求");}
            }
            if(voice==0){
                interrupting=answering();
                log.add("voice.start",interrupting?"回答期间收到发声":"检测到发声");
            }
            if(low&&!weak){log.add("voice.weak","较弱发声候选");weak=true;}
            voice+=FRAME_MS;silence=0;
            if(interrupting&&!paused&&voice>=cfg.interruptMs()+(weak?60:0)){
                log.trace.media(replyTrace,"playback","hold","controller");
                paused=true;log.add("play.pause","暂缓播送，等待短音复核");
            }
            if(interrupting&&voice>=Math.max(500,cfg.interruptMs()+220)){
                discard();interrupting=false;paused=false;
                log.add("play.clear","持续插话，撤回旧回答");
            }
        }else if(voice>0)silence+=FRAME_MS;
        if(voice==0)return;
        track.append(frame);
        if(track.millis()>120000)throw new Problem("单轮语音超过 120 秒");
        if(silence<Math.min(180,Math.max(60,cfg.silenceMs()/2)))return;
        if(voice<40){
            if(silence>=cfg.silenceMs()){clearInput();log.add("voice.short","忽略短促噪声");}
            return;
        }
        if(detection==null){
            short[] input=Arrays.copyOf(track.samples(),(track.millis()-silence)*16);
            var owner=log.trace.next();
            listening=owner;
            detection=pool.submit(()->log.trace.within(owner,()->engine.recognize(input)));deadline=log.now()+45000;
            log.add("asr.request","开始短段识别");
        }
        if(!detection.isDone())return;
        var segment=result(detection);
        if(interrupting){
            if(voice<=540 && segment.acknowledgment()){
                log.trace.media(replyTrace,"playback","resume","controller");
                log.add("play.resume","短附和，保留原回答并续播");clearInput();return;
            }
            discard();interrupting=false;paused=false;
            log.add("play.clear","短段复核为实质插话，清空旧回答");
        }
        int required=cfg.silenceMs()+(segment.unfinished()?620:0);
        if(!answering()&&(silence>=required || (prefetch&&!segment.unfinished()))){
            heard=segment.text();
            String input=heard,prompt=instruction;
            var context=List.copyOf(history);
            var owner=listening;
            replyTrace=owner;
            log.trace.media(owner,"response","start","controller");
            response=pool.submit(()->log.trace.within(owner,()->engine.answer(input,context,prompt)));deadline=log.now()+45000;
            log.add(silence>=required?"model.request":"draft.start","发起回答请求");
        }
        if(silence<required)return;
        if(++turns>32)throw new Problem("单通超过 32 轮");
        log.trace.media(listening,"vad","detected","controller");
        log.add("asr.final",segment.text());
        log.add("turn.end","确认句末，等待 "+silence+" ms"+(segment.unfinished()?"，已延长等待":""));
        confirmed=true;clearInput();
    }
    private void ready(){
        if(response!=null&&response.isDone()){
            answer=result(response);response=null;
            String text=answer;
            int split=0;
            for(int i=0;i<text.length();i++)if("。！？!?\n".indexOf(text.charAt(i))>=0){split=i+1;break;}
            String head=split==0?text:text.substring(0,split);
            String tail=text.substring(head.length()).strip();
            var owner=replyTrace;
            first=pool.submit(()->log.trace.within(owner,()->engine.synthesize(head)));
            if(!tail.isEmpty())rest=pool.submit(()->log.trace.within(owner,()->engine.synthesize(tail)));
            log.add(confirmed?"tts.request":"draft.tts","首句进入合成");
        }
        if(first!=null&&first.isDone()){
            playout.add(result(first));first=null;
            log.trace.media(replyTrace,"response","ready","controller");
            due=log.now()+cfg.latencyMs();log.add("audio.ready","首句可播放");
        }
        if(first==null&&rest!=null&&rest.isDone()){playout.add(result(rest));rest=null;}
    }
    public short[] tick(short[] frame){
        if(closed)throw new Problem("通话已关闭");
        receive(frame);ready();
        if((detection!=null||response!=null||first!=null||rest!=null)&&log.now()>deadline)throw new Problem("语音推理超时");
        if(paused||!confirmed||playout.isEmpty()||log.now()<due)return new short[SAMPLES];
        if(!started){
            started=true;log.add("answer",answer);log.add("play.start","已确认的首句开始播送");
            log.trace.media(replyTrace,"playback","start","controller");
        }
        short[] pcm=playout.element(),out=Audio.frame(pcm,offset);
        log.playout(replyTrace,out);
        if((offset+=SAMPLES)>=pcm.length){
            playout.remove();offset=0;
            if(playout.isEmpty()&&rest==null){
                history.add(new Speech.Message("user",heard));history.add(new Speech.Message("assistant",answer));
                while(history.size()>16)history.remove(0);
                log.trace.media(replyTrace,"playback","end","controller");
                log.add("play.end","回答已播完");discard();
            }
        }
        return out;
    }
    public void close(){closed=true;clearInput();discard();pool.shutdownNow();}
}
