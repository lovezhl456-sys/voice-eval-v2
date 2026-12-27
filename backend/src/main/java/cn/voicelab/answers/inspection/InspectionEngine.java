package cn.voicelab.answers.inspection;

import cn.voicelab.audio.LocalSpeech;
import cn.voicelab.audio.AudioStore;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.answers.inspection.SpokenText.*;

@Service
final class InspectionEngine {
    static final String MODEL="gpt-6.3-astra";
    static final String BUILD="audible-turn-4";
    static final Set<String> FIELDS=Set.of("intent","subject","conditions","correction","context","coverage","clarification","grounding");
    private static final short[] EMPTY={};
    private final LocalSpeech reader,judge;
    InspectionEngine(LocalSpeech reader,@Value("${VOICE_ANSWER_SOCKET:}") String socket){
        this.reader=reader;this.judge=new LocalSpeech(socket);
    }
    record Profile(String revision){}
    String version(boolean model){
        var key=model?judge:reader;
        require(key.available(),model?"未启用 Astra 复核，请先用本机分析":"本机逐词定位未就绪，可继续查看原录音");
        var r=key.exchange(Map.of("op",model?"profile":"spoken-profile"),EMPTY,EMPTY,()->false,in->in.next(Profile.class));
        require(r.revision()!=null&&r.revision().matches("[a-f0-9]{64}"),"本机处理器或复核工作流版本不符");
        return r.revision();
    }
    record Turn(SpokenTrack.Slice slice,Track customer,Track assistant,Cue cue){}
    record Local(SpokenTrack.Quality quality,List<Turn> turns){}
    record Raw(String revision,String outcome,Map<String,String> ratings,String first,String key,String conflict,
               int inputTokens,int outputTokens,int cachedTokens,int writtenTokens,boolean guarded){}
    record Model(String model,Raw evidence,Cue cue,long nanoUsd){}

    Local local(InspectionSource.Input x,AudioStore.Pair pcm,String version,BooleanSupplier stop){
        var scan=SpokenTrack.scan(x,pcm);
        var turns=new ArrayList<Turn>();
        for(var s:scan.turns()){
            var q=read(reader,version,pcm.customer(),s.start(),s.stop(),stop);
            var a=s.voiceMs()==null?new Track("",List.of()):read(reader,version,pcm.assistant(),
                    Math.max(s.start(),s.voiceMs()-100),s.stop(),stop);
            turns.add(new Turn(s,q,a,suggest(q,a,s,pcm.assistant())));
        }
        return new Local(scan.quality(),turns);
    }
    static boolean suitable(Turn t){
        var s=t.slice();
        return s.needsAnswer()&&s.voiceMs()!=null&&s.endMs()!=null&&List.of(t.customer(),t.assistant()).stream().allMatch(a->!a.text().isBlank()&&a.text().length()<=1200);
    }
    static List<String> history(Local local,int turn){
        var hist=new LinkedList<String>();
        int size=0;
        for(int i=turn-2;i>=0&&hist.size()<8;i--){
            Turn t=local.turns().get(i);
            String a=t.assistant().text(),q=t.customer().text();
            size+=a.length()+q.length();
            if(size>2400||a.length()>1200||q.length()>1200)break;
            hist.addFirst(a);hist.addFirst(q);
        }
        return hist;
    }
    Model evaluate(Local local,int turn,String judgeVersion,short[] pcm,BooleanSupplier stop){
        var t=local.turns().get(turn-1);
        require(suitable(t),"没有可核对的本轮回答，请复听");
        var req=Map.of("op","semantic","revision",judgeVersion,"question",t.customer().text(),
                "answer",t.assistant().text(),"history",history(local,turn),"cut",t.slice().tailRisk());
        Raw r=judge.exchange(req,EMPTY,EMPTY,stop,in->in.next(Raw.class),65);
        require(judgeVersion.equals(r.revision())&&r.ratings()!=null&&FIELDS.equals(r.ratings().keySet())
                &&r.ratings().values().stream().allMatch(v->Set.of("YES","NO","UNKNOWN","NA").contains(v))
                &&Set.of("DIRECT","CLARIFY","PARTIAL","UNKNOWN","OFF_TOPIC","GENERAL").contains(r.outcome()),
                "分项判断无效，请核对复核器版本");
        require(!Set.of("DIRECT","CLARIFY").contains(r.outcome())||!t.slice().tailRisk()&&!r.ratings().containsValue("NO"),
                "证据和结论不一致");
        for(String q:List.of(r.first(),r.key(),r.conflict()))
            require(q.length()<=32&&t.assistant().text().contains(q),"模型没有引用本次实播原文");
        Point first=locate(t.assistant(),r.first(),t.slice(),pcm);
        Point key=locate(t.assistant(),r.key(),t.slice(),pcm);
        if(first==null||Set.of("GENERAL","OFF_TOPIC").contains(r.outcome())||r.guarded())return new Model(MODEL,r,new Cue(null,null),cost(r));
        if(key!=null&&(key.ms()<first.ms()||r.outcome().equals("CLARIFY")||r.ratings().containsValue("NO")))key=null;
        return new Model(MODEL,r,new Cue(first,key),cost(r));
    }
    static long cost(Raw r){
        if(r.guarded())return 0;
        long x=r.inputTokens(),y=r.outputTokens(),read=r.cachedTokens(),write=r.writtenTokens();
        require(x>0&&x<=38000&&y>0&&y<=2048&&read>=0&&write>=0&&read+write<=x,"复核用量有误");
        return (x-read-write)*8000+read*400+write*10000+y*40000;
    }
}
