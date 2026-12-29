package cn.voicelab.evaluation;

import cn.voicelab.audio.Audio;
import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.common.*;
import static cn.voicelab.common.Problem.require;
import cn.voicelab.control.*;
import cn.voicelab.library.*;
import cn.voicelab.phone.Phones;
import cn.voicelab.systems.*;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import org.springframework.stereotype.Service;
import static cn.voicelab.audio.Audio.*;

@Service
public class Playback {
    private final Phones phones;
    private final Connections connections;
    private final Library library;
    private final LocalRecognition local;
    public Playback(Phones phones,Connections connections,Library library,LocalRecognition local){
        this.local=local;
        this.phones=phones;this.connections=connections;this.library=library;
    }

    public Recording run(Sample sample,Target target,String mode,String rules,BooleanSupplier stopped,Consumer<String> progress,
                         String group,boolean more) {
        if(mode.equals("DEMO")) return Recording.demo(Integer.parseInt(sample.spec().rule()),target.id());
        Timeline log=new Timeline(progress);
        log.trace.observe(target.localAsr()?"asr":mode.equals("INBOUND")?"inbound":
                mode.equals("DIRECT")?"direct":target.kind().equals("SIP")?"sip":"loopback");
        var m=new Measurements(sample,log,rules,target.localAsr());
        Track in=new Track(),out=new Track();
        int lag=0;
        String error="";
        try {
            // 整段离线识别不推进通话时钟。实际交付选区保留为输入轨，空的助手轨只用于兼容原录音回查。
            if(target.localAsr()){
                requireAsrInput(sample,mode);
                var pcm=library.recordings(sample).getFirst();
                require(pcm.length==sample.spec().durationMs()*16,"原声长度与确认选区不符");
                log.preparing("");
                log.trace.input(1);
                var measured=log.trace.start("asr","local");
                LocalRecognition.Transcript result=null;
                long started=System.nanoTime();
                long elapsed;
                try{
                    result=local.recognize(target,sample.id(),pcm,group,more,stopped);
                    elapsed=Math.round((System.nanoTime()-started)/1_000_000.0);
                }finally{
                    log.trace.finish(measured,result!=null);
                }
                if(stopped.getAsBoolean())throw new CancellationException();
                log.add("input.clip","本机原话识别 · 只读客户选区，不生成回复");
                log.at(sample.spec().durationMs());
                log.add("metric.asr",Integer.toString(result.millis()));
                log.add("metric.asr.load",Integer.toString(result.loadMs()));
                log.add("metric.asr.total",Long.toString(elapsed));
                if("senseSplit".equals(target.config().model())){
                    var windows=result.windows();
                    int skip=log.now()-windows.stream().mapToInt(w->w.end()-w.start()).sum();
                    log.add("metric.asr.skipped",Integer.toString(skip));
                    var ranges=windows.stream().map(w->w.start()+"–"+w.end()).toList();
                    log.record(new Timeline.Event(log.now(),"local.windows",ranges.isEmpty()?"全静音，无解码区间":
                            "识别区间（毫秒） "+String.join("、",ranges)+" · 省去全零静音 "+skip+" ms"));
                }
                log.add("local.recognition",target.revision()+" · 处理 "+elapsed+" ms，含解码 "+result.millis()+" ms"
                        +(result.loadMs()>0?"、加载 "+result.loadMs()+" ms":""));
                if(!result.text().isBlank())log.record(new Timeline.Event(log.now(),"asr.final",result.text()));
                return new Recording(m.result(log.now(),0,""),pcm,new short[pcm.length]);
            }
            if(mode.equals("INBOUND")){
                var call=phones.answer(target,log,stopped);
                for(int i=0;i<call.caller().length;i+=SAMPLES){
                    m.input(frame(call.caller(),i),0,i/16);
                    m.output(frame(call.assistant(),i),i/16);
                }
                return new Recording(m.result(call.caller().length/16,call.lag(),""),call.caller(),call.assistant());
            }
            var clips=library.recordings(sample);
            boolean direct=mode.equals("DIRECT");
            if(direct&&("STREAM".equals(target.kind())||"FISH".equals(target.kind())))
                log.trace.measurePlayout(PlayoutMeter.Transport.valueOf(target.kind()));
            boolean pcma=mode.equals("PCMA") || (mode.equals("PHONE") && sample.spec().wire().equals("pcma"));
            String instruction=sample.spec().instruction();
            try(Session session=direct ? connections.open(target,log,instruction,stopped) :
                    phones.dial(target,log,stopped,instruction,pcma);Clock clock=new Clock()){
                try{
                    lag=drive(clock,session,sample,clips,in,out,m,log,stopped,Set.of("FISH","SIP","STREAM").contains(target.kind()));
                }catch(Exception failure){
                    // 中途失败也要在关闭连接前固定最后已写位置。任务取消仍由原调度器处理。
                    var meter=log.trace.playout();
                    if(meter!=null)synchronized(session){
                        meter.seal(out.millis(),failure instanceof CancellationException?"STOPPED":"ERROR",session.busy());
                    }
                    throw failure;
                }
            }
            log.check();
        } catch(CancellationException e){throw e;}
        catch(Exception e){error=Problem.reason(e);log.add("error",error);}
        return new Recording(m.result(in.millis(),lag,error),in.samples(),out.samples());
    }

    public static void requireAsrInput(Sample sample,String mode){
        var spec=sample.spec();
        require("DIRECT".equals(mode)&&"USER".equals(sample.source())&&"SINGLE".equals(sample.mode())
                &&spec.clips().size()==1&&spec.durationMs()>0&&spec.durationMs()<=120000
                &&spec.rule()!=null&&!spec.rule().isBlank(),"本机识别只支持直接回放已确认的单段原话识别用例");
        var event=Json.parse(spec.rule()).path("labelEvent");
        require(event.path("v").asInt()==1&&"ASR".equals(event.path("action").asText())&&event.path("start").asInt(-1)==0
                &&event.path("end").asInt(-1)==spec.durationMs()&&!event.path("reference").asText("").isBlank(),
                "请选择从标注生成的原话识别用例，时序或对话题请换用交互型系统");
        require(spec.instruction().isBlank()&&spec.expected().isBlank(),"本机识别不使用指令或回答短语，请选择无指令的原话识别题");
    }

    static int drive(MediaClock clock,Session session,Sample sample,List<short[]> clips,Track in,Track out,
                      Measurements metric,Timeline log,BooleanSupplier stopped,boolean remote) throws java.io.IOException {
        var meter=log.trace.playout();
        // 只对计量的会话与其协议回调共用监视器。其他接入不持有对端锁。
        Object boundary=meter==null?out:session;
        long peak=0;
        int index=0,offset=0,ended=-1,lastEnd=-1,clipStart=0;
        boolean hold=sample.mode().equals("HOLD");
        boolean interrupt=List.of("BARGE","BACKCHANNEL").contains(sample.mode());
        int limit=sample.source().equals("BENCH")?Math.min(1000000,Math.max(200000,sample.spec().durationMs()+180000)):200000;
        for(int ms=0;ms<limit;ms+=FRAME_MS){
            clock.tick(ms);
            if(meter==null)log.at(ms);
            else synchronized(session){
                log.at(ms);
                if(log.observer!=null)log.observer.begin(ms);
            }
            if(ms%500==0){
                Runtime jvm=Runtime.getRuntime();
                long heap=(jvm.totalMemory()-jvm.freeMemory())/1048576;
                if(heap>peak){peak=heap;log.add("metric.heap",Long.toString(heap));}
            }
            if(stopped.getAsBoolean())throw new CancellationException();
            if(ended>=0 && index+1<clips.size()){
                // 只在本轮一直没有回应时应用等待上限。长回复播完后还需保留轮间间隔。
                boolean heard=metric.last>=clipStart;
                boolean next=interrupt ? metric.first>=0 && ms>=metric.first+sample.spec().afterMs() :
                        heard && !session.busy() && ms>=metric.last+Math.max(320,sample.spec().afterMs());
                if(next){index++;offset=0;ended=-1;clipStart=ms;}
                else if(!heard && ms-ended>12000 && !session.busy()) break;
            }
            short[] x=new short[SAMPLES];
            if(ended<0) {
                if(offset==0)log.trace.input(index+1);
                if(offset==0)log.add("input.clip","投递第 "+(index+1)+" 段录音");
                var clip=clips.get(index);
                x=frame(clip,offset);
                offset+=SAMPLES;
                if(offset>=clip.length){ended=ms+FRAME_MS;lastEnd=ended;}
                metric.input(x,index,ms);
            }
            in.append(x);
            short[] y=session.tick(x);
            if(ended==ms+FRAME_MS && index+1==clips.size())session.endOfInput();
            metric.output(y,ms);
            synchronized(boundary){
                out.append(y);
                if(meter!=null)meter.written(y.length);
                if(log.observer!=null)log.observer.committed(y.length);
                log.check();
                if(ended<0 || index+1<clips.size())continue;
                String cause=null;
                if(metric.observationEnd()>0){
                    if(metric.finishCapture(ms,session::busy))cause=metric.captureReason();
                }else if(hold && ms-lastEnd>=3200)cause="HOLD";
                else if(!session.busy()){
                    int since=ms-Math.max(lastEnd,metric.last);
                    if(metric.last>=clipStart && since>=(remote?1200:540) && (!interrupt || metric.after>=0 ||
                            sample.mode().equals("BACKCHANNEL") || ms-lastEnd>4000))cause="QUIET";
                    else if(ms-lastEnd>=(remote?12000:5500) && metric.last<clipStart)cause="NO_VOICE";
                }
                if(cause!=null){
                    if(meter!=null)meter.seal(out.millis(),cause,session.busy());
                    return clock.lag();
                }
            }
        }
        if(ended<0 || index+1>=clips.size())throw new Problem("单通超时，已保留部分声音");
        log.add("input.skipped","未出现下一段录音所需的发声条件");
        throw new Problem("后续录音未能送出，本通按执行失败保留");
    }
}
