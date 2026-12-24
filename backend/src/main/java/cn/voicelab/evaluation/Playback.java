package cn.voicelab.evaluation;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Problem;
import cn.voicelab.control.*;
import cn.voicelab.library.*;
import cn.voicelab.phone.Phones;
import cn.voicelab.systems.*;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import org.springframework.stereotype.Service;
import static cn.voicelab.audio.Audio.*;

@Service
public class Playback {
    private final Phones phones;
    private final Connections connections;
    private final Library library;
    public Playback(Phones phones, Connections connections, Library library){
        this.phones=phones;this.connections=connections;this.library=library;
    }

    public Recording run(Sample sample,Target target,String mode,BooleanSupplier stopped) {
        if(mode.equals("DEMO")) return Recording.demo(Integer.parseInt(sample.spec().rule()),target.id());
        Timeline log=new Timeline();
        var m=new Measurements(sample,log);
        Track in=new Track(),out=new Track();
        int lag=0;
        String error="";
        try {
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
            boolean pcma=mode.equals("PCMA") || (mode.equals("PHONE") && sample.spec().wire().equals("pcma"));
            String instruction=sample.spec().instruction();
            try(Session session=direct ? connections.open(target,log,instruction) :
                    phones.dial(target,log,stopped,instruction,pcma)){
                lag=drive(session,sample,clips,in,out,m,log,stopped,Set.of("FISH","SIP","STREAM").contains(target.kind()));
            }
            log.check();
        } catch(CancellationException e){throw e;}
        catch(Exception e){error=Problem.reason(e);log.add("error",error);}
        return new Recording(m.result(in.millis(),lag,error),in.samples(),out.samples());
    }

    private int drive(Session session,Sample sample,List<short[]> clips,Track in,Track out,
                      Measurements metric,Timeline log,BooleanSupplier stopped,boolean remote) {
        Clock clock=new Clock();
        long peak=0;
        int index=0,offset=0,ended=-1,lastEnd=-1,clipStart=0;
        boolean hold=sample.mode().equals("HOLD");
        boolean interrupt=List.of("BARGE","BACKCHANNEL").contains(sample.mode());
        int limit=sample.source().equals("BENCH")?Math.min(1000000,Math.max(200000,sample.spec().durationMs()+180000)):200000;
        for(int ms=0;ms<limit;ms+=FRAME_MS){
            clock.tick(ms);
            log.at(ms);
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
            out.append(y);
            log.check();
            if(ended<0 || index+1<clips.size())continue;
            if(metric.observationEnd()>0){
                if(ms>=metric.observationEnd())return clock.lag();
                continue;
            }
            if(hold && ms-lastEnd>=3200) return clock.lag();
            if(session.busy())continue;
            int since=ms-Math.max(lastEnd,metric.last);
            if(metric.last>=clipStart && since>=(remote?1200:540) && (!interrupt || metric.after>=0 ||
                    sample.mode().equals("BACKCHANNEL") || ms-lastEnd>4000))return clock.lag();
            if(ms-lastEnd>=(remote?12000:5500) && metric.last<clipStart)return clock.lag();
        }
        if(ended<0 || index+1>=clips.size())throw new Problem("单通超时，已保留部分声音");
        log.add("input.skipped","未出现下一段录音所需的发声条件");
        throw new Problem("后续录音未能送出，本通按执行失败保留");
    }
}
