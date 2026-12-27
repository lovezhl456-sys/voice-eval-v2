package cn.voicelab.labeling;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import cn.voicelab.library.*;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.node.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

// 只冻结人已核对的事件及相对时间。模型转写、对侧音轨和标注备注都不进入被测系统。
@Service
public class LabelCases {
    public record Request(int version,int index,int fromMs,int toMs,String title,String expected,String instruction,String purpose,
                          String waitMode,Integer resumeEndMs,
                          @JsonInclude(JsonInclude.Include.NON_DEFAULT) boolean captureReply,
                          @JsonInclude(JsonInclude.Include.NON_NULL) Boolean finishPending){
        Request withCapture(){
            String name=title.length()<=148?title+" · 延长收音":title;
            return new Request(version,index,fromMs,toMs,name,expected,instruction,purpose,waitMode,resumeEndMs,true,true);
        }
    }
    public record Save(Request request,String signature){}
    public record Saved(Sample sample,boolean existing,String family){}
    public record Preview(String title,String action,int startMs,int endMs,int durationMs,
                          String expected,String instruction,String clip,String signature,String waitMode,Integer resumeEndMs,boolean captureReply,
                          @JsonInclude(JsonInclude.Include.NON_NULL) Integer afterResumeMs){}
    private record Conversion(Preview preview,short[] pcm,String rule,String family,String split,String source){}
    private final Labels labels;
    private final Library library;
    private final AudioStore audio;
    private final JdbcTemplate db;
    public LabelCases(Labels labels,Library library,AudioStore audio,JdbcTemplate db){
        this.labels=labels;this.library=library;this.audio=audio;this.db=db;
    }

    public Request defaults(String id,int version,int index,String purpose){
        var doc=labels.get(id,0,false);
        if(doc.path("version").asInt()!=version)throw new Problem(409,"标注已有新版本，请重新核对片段");
        return CaseProposal.suggest(doc,index,purpose);
    }
    public Preview preview(String id,Request req){return prepare(id,req,false).preview();}

    private Conversion prepare(String id,Request req,boolean lock){
        require(req!=null,"请先核对用例草稿");
        var d=labels.get(id,0,lock);
        if(req.version()!=d.path("version").asInt())throw new Problem(409,"标注已更新，请重新核对当前版本");
        require(Set.of("evaluation","dev","holdout").contains(d.path("split").asText())&&!d.path("allowed").asBoolean(),
                "训练材料不能转为评测用例，请改选独立评测来源");
        var item=d.path("items").path(req.index());
        String purpose=Objects.toString(req.purpose(),"timing");
        require(Set.of("timing","text").contains(purpose),"请选择话轮或转写评测");
        boolean asr=purpose.equals("text");
        require(ReviewScope.has(item,purpose),asr?"请先人工确认原话":"请先人工确认时序并保存助手动作");
        ReviewScope.clearForUse(db,id,req.version(),req.index(),asr?"TEXT":"TURN");
        String action=asr?"ASR":item.path("action").asText("");
        require(Set.of("REPLY","WAIT","STOP","CONTINUE","ASR").contains(action),"请先核对并保存助手预期动作");
        int from=req.fromMs(),to=req.toMs();
        int start=item.path("startMs").asInt(),end=item.path("endMs").asInt();
        boolean response=action.equals("REPLY"), wait=action.equals("WAIT");
        int a=wait||response?end:start,b=wait?item.path("untilMs").asInt():end;
        require(from>=0 && to>from && to<=d.path("durationMs").asInt() && to-from<=120000,
                "请选择原声内不超过 120 秒的回放范围");
        require(from<=start&&to>=b&&end>start&&b>=a&&(!wait||b-a>=20),"回放范围必须包含已确认的片段和判定区间");
        if(wait&&b<d.path("durationMs").asInt())
            require(to>=Math.min(d.path("durationMs").asInt(),b+300),"请保留停顿后的原声，至少再带入 300 毫秒");
        String waitMode=Objects.toString(req.waitMode(),wait?"auto":"");
        require(wait?Set.of("auto","pause","confirmed","reply","replyConfirmed").contains(waitMode):waitMode.isEmpty(),"只有等待题可以选择续说检查范围");
        Integer resume=null;
        if("confirmed".equals(waitMode)||"replyConfirmed".equals(waitMode)){
            require(req.resumeEndMs()!=null&&req.resumeEndMs()>=b+60&&req.resumeEndMs()<=to,
                    "续说终点须在等待终点至少 60 毫秒后，且在回放选区内");
            resume=req.resumeEndMs()-from;
        }else require(req.resumeEndMs()==null,"请明确选择指定续说终点，或清空该时间");
        if(asr)require(from==start&&to==end&&!Labels.normal(item.path("text").asText()).isEmpty(),"识别题只回放已确认原话的完整片段，参考文字不能为空");
        if(!asr&&!wait&&!response)require(start-from>=200,"插话或附和用例须保留前面的提问，让助手有机会开始播报");
        String title=Problem.label(req.title(),160,"用例名称");
        String expected=Objects.toString(req.expected(),"").strip(),instruction=Objects.toString(req.instruction(),"").strip();
        require(expected.length()<=400&&instruction.length()<=1000,"预期答案或任务指令过长");
        require(expected.isBlank()||response,"仅接话用例可检查回答文字");
        String track=d.path("track").asText();
        var pcm=Audio.annotationTrack(audio.file(track));
        require(to*16<=pcm.length,"选区超过录音长度");
        short[] part=Arrays.copyOfRange(pcm,from*16,to*16);
        require(Audio.level(part)>8,"选区内没有可用声音");
        String key=Json.hash(Audio.wav(part));
        require(db.queryForObject("""
             SELECT COUNT(*) FROM vl_annotation WHERE payload->>'$.split'='train' AND
             (payload->>'$.track' IN (?,?) OR payload->>'$.other' IN (?,?))
             """,Integer.class,track,key,track,key)==0,"同一音轨或片段已划为训练材料，不能用于评测");
        String source=d.path("source").asText();
        var family=family(source,track,key,d.path("split").asText());
        var rule=Json.MAPPER.createObjectNode();
        var event=rule.putObject("labelEvent").put("v",1).put("action",action).put("start",a-from).put("end",b-from);
        if(asr)event.put("reference",item.path("text").asText());
        if("pause".equals(waitMode))event.put("pauseOnly",true);
        if("reply".equals(waitMode)||"replyConfirmed".equals(waitMode))event.put("requireReply",true);
        if(resume!=null)event.put("resumeEnd",resume);
        if(req.captureReply()){
            require(response||wait&&event.path("requireReply").asBoolean(),"延长收音只适用于接话题或明确要求续说后接话的等待题");
            event.put("captureReply",true);
            if(!Boolean.FALSE.equals(req.finishPending()))event.put("finishPending",true);
        }else require(req.finishPending()==null,"仅延长收音可等待已经开始的回答");
        String signature=Json.digest(List.of(id,req,key,rule,family));
        // 句末后的声音可能是尾音、背景声或另一个问题。只提示原声核对，绝不自动调整时序。
        int later=!lock&&"replyConfirmed".equals(waitMode)?VoiceActivity.sustainedStart(part,resume):-1;
        var preview=new Preview(title,action,a-from,b-from,to-from,expected,instruction,key,signature,waitMode,resume,req.captureReply(),
                later<0?null:later);
        return new Conversion(preview,part,Json.write(rule),family.get(0),family.get(1),source);
    }

    private List<String> family(String source,String track,String clip,String usage){
        var groups=db.queryForList("""
            SELECT DISTINCT h.family, h.split_name FROM vl_sample s
            JOIN vl_family_member m ON m.sample_id=s.id JOIN vl_holdout h ON h.family=m.family
            WHERE s.id=? OR JSON_CONTAINS(s.spec->'$.clips',JSON_QUOTE(?))
               OR JSON_CONTAINS(s.spec->'$.clips',JSON_QUOTE(?)) OR EXISTS(
                SELECT 1 FROM vl_label_case c JOIN vl_annotation r ON c.annotation_id=r.id AND c.version=r.version
                WHERE c.sample_id=s.id AND r.payload->>'$.track'=?)
            """,source,track,clip,track);
        require(groups.size()<=1,"同一原声关联了多个同源组，请先核对划分");
        String split=switch(usage){case "dev"->"DEVELOP";case "holdout"->"HOLDOUT";default->"REGRESSION";};
        if(groups.isEmpty())return List.of("标注-"+track.substring(0,20),split);
        var group=groups.getFirst();
        String prior=group.get("split_name").toString();
        require(prior.equals(split),"该原声已有不同用途的同源组，请沿用原分组用途");
        return List.of(group.get("family").toString(),prior);
    }

    @Transactional
    public Saved save(String id,Save body){
        require(body!=null,"请先核对用例草稿");
        var req=body.request();
        var c=prepare(id,req,true);
        var p=c.preview();
        if(!p.signature().equals(body.signature()))throw new Problem(409,"草稿条件已变，请重新预览");
        String hash=audio.save(c.pcm());
        require(hash.equals(p.clip()),"回放录音发生变化");
        var sample=library.save("USER",p.title(),"SINGLE",new Sample.Spec(List.of(hash),p.expected(),
                p.instruction(),0,p.durationMs(),"pcm",c.rule()),null,null);
        var previous=db.queryForList("""
            SELECT sample_id FROM vl_label_case WHERE annotation_id=? AND version=? AND position_no=? AND sample_id=?
            """,String.class,id,req.version(),req.index(),sample.id());
        if(!previous.isEmpty())return new Saved(sample,true,c.family());
        db.update("INSERT INTO vl_holdout(family,split_name) VALUES(?,?) ON DUPLICATE KEY UPDATE family=family",c.family(),c.split());
        var group=db.queryForMap("SELECT split_name,used_job FROM vl_holdout WHERE family=? FOR UPDATE",c.family());
        require(c.split().equals(group.get("split_name")),"原同源组的用途已变，请重新预览");
        if("HOLDOUT".equals(c.split())){
            require(group.get("used_job")==null && db.queryForObject("""
               SELECT COUNT(*) FROM vl_run r JOIN vl_sample s ON r.sample_id=s.id
               WHERE s.id=? OR JSON_CONTAINS(s.spec->'$.clips',JSON_QUOTE(?)) OR
                     JSON_CONTAINS(s.spec->'$.clips',JSON_QUOTE(?))
               """,Integer.class,c.source(),hash,labels.get(id,req.version(),false).path("track").asText())==0,
               "原件或同源组已用过，不能作为新的留出题");
        }
        db.update("""
           INSERT INTO vl_family_member(sample_id,family) VALUES(?,?) ON DUPLICATE KEY UPDATE family=family
           """,sample.id(),c.family());
        require(c.family().equals(db.queryForObject("SELECT family FROM vl_family_member WHERE sample_id=? FOR UPDATE",
                String.class,sample.id())),"该录音已加入其他同源组");
        db.update("INSERT INTO vl_label_case(annotation_id,version,position_no,sample_id,start_ms,end_ms) VALUES(?,?,?,?,?,?)",
                id,req.version(),req.index(),sample.id(),req.fromMs(),req.toMs());
        return new Saved(sample,false,c.family());
    }
    // 语义版本按原用例、原标注版本和位置回查。换了标注版本仍可读历史判据。
    private static final String SEMANTIC_LINK="""
             (SELECT z.source_key FROM vl_semantic_case z WHERE z.sample_id=c.sample_id AND z.annotation_id=c.annotation_id
               AND z.version=c.version AND z.position_no=c.position_no ORDER BY z.revision DESC LIMIT 1) semanticKey,
             (NOT EXISTS(SELECT 1 FROM vl_annotation n WHERE n.id=c.annotation_id AND n.kind='annotation' AND n.version>c.version)
               AND JSON_UNQUOTE(JSON_EXTRACT(s.spec->>'$.rule','$.labelEvent.action')) <> 'ASR') semanticCurrent
             """;
    public Object list(String id){
        return db.queryForList("""
             SELECT c.version,c.position_no AS itemIndex,c.sample_id AS sample,s.title,
                 c.start_ms AS startMs,c.end_ms AS endMs,s.spec->>'$.rule' AS rule,%s
             FROM vl_label_case c JOIN vl_sample s ON s.id=c.sample_id
             WHERE c.annotation_id=? ORDER BY c.created DESC, c.version DESC
             """.formatted(SEMANTIC_LINK),id);
    }
    public Object source(String sample){
        return db.queryForList("""
             SELECT c.annotation_id AS annotation,c.version,c.position_no AS itemIndex,c.start_ms AS startMs,c.end_ms AS endMs,%s
             FROM vl_label_case c JOIN vl_sample s ON s.id=c.sample_id WHERE c.sample_id=? ORDER BY c.created DESC
             """.formatted(SEMANTIC_LINK),sample);
    }
}
