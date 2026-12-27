package cn.voicelab.answers;

import cn.voicelab.audio.LocalSpeech;
import cn.voicelab.common.*;
import cn.voicelab.systems.LocalRecognition;
import java.util.*;
import java.util.concurrent.CancellationException;
import java.util.function.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

@Service
public final class AnswerEngine {
    private static final short[] EMPTY=new short[0];
    private final LocalRecognition asr;
    private final LocalSpeech judge;
    private final JdbcTemplate db;

    public AnswerEngine(LocalRecognition asr,@Value("${VOICE_ANSWER_SOCKET:}") String socket,JdbcTemplate db){
        this.asr=asr;this.judge=new LocalSpeech(socket);this.db=db;
    }
    public record Availability(boolean speech,boolean judge){}
    public Availability available(){return new Availability(asr.available(),asr.available()&&judge.available());}
    private record Profile(String revision){}
    record Versions(String speech,String judge,String model){}
    Versions versions(boolean needed,String asrModel){
        String selected=Objects.toString(asrModel,"qwen");
        require(Set.of("qwen","sense").contains(selected),"请选择本机整段识别器");
        require(asr.available(),"本机转写未启用。仍可根据原声人工核对");
        String model="";
        if(needed){
            require(judge.available(),"GPT 内容判断未启用，请改选只转写或人工核对");
            var profile=judge.exchange(Map.of("op","profile"),EMPTY,EMPTY,()->false,in->in.next(Profile.class));
            require(profile.revision()!=null&&profile.revision().matches("[0-9a-f]{64}"),"回答判断引擎未就绪，请核对 GPT 工作流或只转写");
            model=profile.revision();
        }
        var name=asr.profiles().stream().filter(p->p.model().equals(selected)).findFirst()
                .orElseThrow(()->new Problem("尚未启用所选识别器，请核对本机配置或换用另一种转写"));
        return new Versions(name.digest(),model,selected);
    }
    public record Text(String text,int millis,int loadMs,boolean reused){}
    public record Advice(String revision,String status,String code,String reason,int millis,String topic){}
    public record Result(Text customer,Text assistant,Advice advice,long elapsedMs){}
    private static void active(BooleanSupplier stopped){if(stopped.getAsBoolean())throw new CancellationException();}
    private Text text(String track,String lane,String lang,Versions versions,short[] pcm,boolean more,BooleanSupplier stopped){
        active(stopped);
        String version=versions.speech();
        var id=Json.digest(List.of("answer-track-v1",track,lane,lang,version));
        var found=db.query("""
            SELECT transcript FROM vl_answer_text WHERE id=? AND track=? AND lane=? AND lang=? AND asr=?
            """,(rs,n)->new Text(rs.getString(1),0,0,true),id,track,lane,lang,version);
        if(!found.isEmpty())return found.getFirst();
        var t=asr.recorded(versions.model(),version,lang,pcm,more,stopped);
        active(stopped);
        db.update("""
            INSERT INTO vl_answer_text(id,track,asr,lane,lang,transcript,millis,load_ms) VALUES (?,?,?,?,?,?,?,?)
            """,id,track,version,lane,lang,t.text(),t.millis(),t.loadMs());
        return new Text(t.text(),t.millis(),t.loadMs(),false);
    }

    static Advice validate(Advice a,String revision){
        require(a!=null&&revision.equals(a.revision())&&a.code()!=null&&a.reason()!=null&&a.reason().length()<=100
                &&a.millis()>=0&&a.millis()<=180000&&a.topic()!=null
                &&Set.of("OTHER","SAME","UNCLEAR","SKIPPED","MISSING").contains(a.topic()),"内容判断引擎中断或版本已变化，请核对后重试");
        String category=switch(a.code()){
            case "VALUE","ACTION" -> "DIRECT";
            case "CLARIFY" -> "CLARIFY";
            case "PARTIAL" -> "PARTIAL";
            case "ACK","INTRO","GAP" -> "GENERAL";
            case "MISMATCH","DIFFERENT" -> "OFF_TOPIC";
            case "CONTEXT","UNCERTAIN","CONFLICT" -> "UNKNOWN";
            default -> throw new Problem("未知的内容判断代码");
        };
        if("PENDING".equals(a.status())){
            require(Set.of("VALUE","ACTION","CLARIFY","GAP","MISMATCH","PARTIAL").contains(a.code())&&"SKIPPED".equals(a.topic()),
                    "无效的中间判断");
        }else{
            require(category.equals(a.status()),"内容分类与依据不符");
            if("PARTIAL".equals(category))require(Set.of("SAME","MISSING").contains(a.topic()),"未确认内容遗漏依据");
            if("MISSING".equals(a.topic()))require(Set.of("PARTIAL","UNKNOWN").contains(category),"遗漏依据和分类不符");
            if(Set.of("DIRECT","CLARIFY").contains(category))require(a.topic().equals("SAME"),"未核实回答话题");
            if("OFF_TOPIC".equals(category))require(a.topic().equals("OTHER"),"未核实跑题依据");
        }
        return a;
    }
    private Advice check(Result text,boolean cut,String revision,boolean more,BooleanSupplier stopped){
        String q=text.customer().text(),a=text.assistant().text();
        if(q.isBlank()||a.isBlank()||q.length()>1200||a.length()>1200)
            return new Advice(revision,"UNKNOWN","UNCERTAIN","转写为空或超过内容判断范围，请直接复听",0,"SKIPPED");
        var prior=text.advice();
        require(prior==null||"PENDING".equals(validate(prior,revision).status()),"请检查内容核对进度");
        var message=Map.of("op",prior==null?"check":"topic","revision",revision,"question",q,"answer",a,"cut",cut,
                "code",prior==null?"":prior.code(),"more",more);
        var reply=validate(judge.exchange(message,EMPTY,EMPTY,stopped,in->in.next(Advice.class)),revision);
        if(prior==null)return reply;
        require(!"PENDING".equals(reply.status()),"话题核对未完成");
        return new Advice(revision,reply.status(),reply.code(),reply.reason(),reply.millis()+prior.millis(),reply.topic());
    }
    Result step(AnswerSources.Checked call,Versions versions,Result prior,boolean more,
                BooleanSupplier stopped,Consumer<String> stage){
        long start=System.nanoTime();
        if(prior!=null){
            stage.accept(prior.advice()==null?"核对回答内容":"核对双方话题");
            var advice=check(prior,call.scan().cut(),versions.judge(),more,stopped);
            return new Result(prior.customer(),prior.assistant(),advice,prior.elapsedMs()+(System.nanoTime()-start)/1000000);
        }
        var input=call.input();
        stage.accept("转写客户选区");
        var q=text(input.spec().clips().getFirst(),"customer",input.lang(),versions,call.tracks().clip(),true,stopped);
        stage.accept("转写助手实播");
        var a=text(input.assistant(),"assistant",input.lang(),versions,call.tracks().assistant(),more,stopped);
        active(stopped);
        return new Result(q,a,null,(System.nanoTime()-start)/1000000);
    }
}
