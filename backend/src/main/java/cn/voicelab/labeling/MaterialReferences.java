package cn.voicelab.labeling;

import cn.voicelab.common.*;
import cn.voicelab.library.MaterialCatalog;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

// 管理端单独核对已完成的预标。模型请求、盲审和原始候选都不包含本次读取的原文。
@Service
public class MaterialReferences {
    public record Comparison(String id,int version,String track,int duration,List<Integer> starts,String reference,String prediction,
                             String crossCheck,boolean different,int existing,String signature,String caution,String notice){}
    public record Choice(String id,int version,String signature,boolean confirmed){}
    public record Saved(String id,int version,int index,boolean existing){}
    record Prediction(String text,String check,List<Integer> starts){}
    private final Labels labels;
    private final MaterialCatalog catalog;
    private final LabelTasks tasks;
    private final JdbcTemplate db;
    public MaterialReferences(Labels labels,MaterialCatalog catalog,LabelTasks tasks,JdbcTemplate db){
        this.labels=labels;this.catalog=catalog;this.tasks=tasks;this.db=db;
    }

    static String transcript(JsonNode row){
        var cn=row.path("cn");
        require("zh".equals(row.path("language").asText())&&row.path("clips").size()==1
                &&cn.path("review").isBoolean(),"仅核对来源明确的中文单轨原题");
        require(!cn.path("review").asBoolean()||"文本含拉丁字母".equals(cn.path("reason").asText()),
                "原集还有其他复核要求，请回到公开基准查看");
        var ref=cn.path("reference");
        String family=row.path("family").asText(),recording=cn.path("recording").asText();
        String value;
        switch(row.path("suite").asText()){
            case "easyturn" -> {
                require("真人".equals(recording)&&Set.of("complete","incomplete").contains(family),
                        "仅支持 Easy-Turn 真人完整句和未完句");
                String text=ref.path("txt").asText("").strip();
                String suffix="complete".equals(family)?"<COMPLETE>":"<INCOMPLETE>";
                require(text.endsWith(suffix),"原集句末标记与题目不一致");
                value=text.substring(0,text.length()-suffix.length()).strip();
            }
            case "humdial" -> {
                require("真人场景".equals(recording)&&Set.of("pause","wait","shift","backchannel").contains(family),
                        "仅支持 HumDial 真人停顿、等待、转题和附和");
                var segments=ref.path("speech_segments");
                require(segments.isArray()&&segments.size()==("pause".equals(family)?1:2),"原集发言段数与题目不一致");
                var joined=new StringBuilder();
                for(var part:segments){
                    require(part.path("text").isTextual(),"原集发言缺少原文");
                    String text=part.path("text").asText().replace("[break]","").strip();
                    require(!Labels.normal(text).isEmpty(),"原集发言文字不完整");
                    joined.append(text);
                }
                value=joined.toString();
            }
            default -> throw new Problem("当前数据集未支持原文核对");
        }
        require(value.length()<=4000&&!Labels.normal(value).isEmpty()&&value.chars().noneMatch(c->"<>[]".indexOf(c)>=0),
                "原文为空、过长或含未识别标记，请逐段核对");
        return value;
    }

    public List<Comparison> preview(List<LabelTasks.Entry> entries){
        require(entries!=null&&!entries.isEmpty()&&entries.size()<=20,"每次核对 1 至 20 份录音");
        var result=new ArrayList<Comparison>();
        var seen=new HashSet<String>();
        for(var e:entries){
            require(e!=null&&e.id()!=null&&!e.id().isBlank()&&e.version()>0&&seen.add(e.id()),"请选择不同的录音和有效版本");
            try{result.add(compare(e.id(),e.version(),false));}
            catch(Problem ex){
                result.add(new Comparison(e.id(),e.version(),"",0,List.of(),"","","",false,-1,"","",ex.getMessage()));
            }
        }
        return result;
    }

    private Comparison compare(String id,int version,boolean lock){
        var doc=labels.get(id,0,lock);
        if(doc.path("version").asInt()!=version)throw new Problem(409,"标注版本已变化，请刷新后重新核对");
        var source=doc.path("sourceMaterial");
        String material=source.path("id").asText(""),track=doc.path("track").asText("");
        require("material".equals(doc.path("sourceType").asText())&&!material.isBlank()
                &&("material:"+material).equals(doc.path("source").asText())&&"zh".equals(doc.path("lang").asText())
                &&"evaluation".equals(doc.path("split").asText())&&!doc.path("allowed").asBoolean(true)
                &&source.path("index").asInt(-1)==0&&doc.path("other").asText("").isBlank(),
                "只可核对公开基准导入的中文评测原声");
        String task=doc.path("proposal").asText("");
        require(!task.isBlank()&&db.queryForObject("""
                SELECT COUNT(*) FROM vl_label_task WHERE id=? AND annotation_id=? AND engine='local'
                  AND state='COMPLETED' AND output_version IS NOT NULL AND output_version<=?
                """,Integer.class,task,id,version)==1,"需要已有本机预标填入的候选版本");
        var row=catalog.group(material,false).getFirst();
        verifySource(source,track,row);
        String reference=transcript(row);
        var parts=tasks.parts(id,task);
        require(!parts.isEmpty(),"预标候选已不可用");
        var prediction=prediction(parts);
        int duration=doc.path("durationMs").asInt(),existing=-1;
        var items=doc.path("items");
        boolean edited=false;
        for(int i=0;i<items.size();i++){
            var item=items.path(i);
            edited|=!item.path("machine").asBoolean();
            if(item.path("startMs").asInt(-1)==0&&item.path("endMs").asInt(-1)==duration&&ReviewScope.has(item,"text")
                    &&"reference".equals(item.at("/reviewSources/text").asText())&&reference.equals(item.path("text").asText())){
                existing=i;break;
            }
        }
        String notice=blocked(id,version)?"有在途预标或待处理质检，请先回查":
            edited&&existing<0?"已有修订，请到标注详情核对":"";
        String caution=row.at("/cn/review").asBoolean()?"原文含拉丁字母，请先听英文读法，再决定是否保留原拼写。":"";
        String signature=notice.isEmpty()?Json.digest(List.of(id,version,track,task,reference,duration,existing,caution)):"";
        return new Comparison(id,version,track,duration,prediction.starts(),reference,prediction.text(),prediction.check(),
                !Labels.normal(reference).equals(Labels.normal(prediction.text())),existing,signature,caution,notice);
    }
    static Prediction prediction(List<JsonNode> parts){
        var text=new StringBuilder();
        var starts=new ArrayList<Integer>();
        boolean same=!parts.isEmpty(),diff=false;
        for(var part:parts){
            text.append(part.path("text").asText(""));
            starts.add(part.path("startMs").asInt());
            String check=part.path("textCheck").asText("");
            same&="agree".equals(check);
            diff|="different".equals(check);
        }
        return new Prediction(text.toString(),diff?"different":same?"agree":"unknown",starts);
    }
    static void verifySource(JsonNode source,String track,JsonNode row){
        require(!track.isBlank()&&track.equals(source.path("hash").asText())&&track.equals(row.at("/clips/0/hash").asText())
                &&source.path("revision").asText().equals(row.path("revision").asText())
                &&source.path("suite").asText().equals(row.path("suite").asText())
                &&source.path("number").asText().equals(row.at("/cn/number").asText()),"原集版本或音轨已变化，不能沿用原文");
    }
    boolean blocked(String id,int version){
        return Boolean.TRUE.equals(db.queryForObject("""
            SELECT EXISTS(SELECT 1 FROM vl_label_task WHERE annotation_id=? AND state IN ('QUEUED','RUNNING'))
              OR EXISTS(SELECT 1 FROM vl_check_item i JOIN vl_check_round r ON i.round_id=r.id
                WHERE i.annotation_id=? AND i.version=? AND r.kind='MANUAL'
                  AND (i.state NOT IN ('AGREED','DECIDED') OR i.matches_reference=0))
            """,Boolean.class,id,id,version));
    }

    @Transactional
    public Saved save(Choice choice){
        require(choice!=null&&choice.id()!=null&&choice.version()>0&&choice.confirmed()&&choice.signature()!=null
                &&!choice.signature().isBlank(),"请先核对原文，明确选择使用原集依据");
        var check=compare(choice.id(),choice.version(),true);
        require(check.notice().isBlank(),check.notice());
        if(!choice.signature().equals(check.signature()))throw new Problem(409,"预览已变化，请重新核对原集");
        if(check.existing()>=0)return new Saved(check.id(),check.version(),check.existing(),true);
        int index=labels.get(check.id(),check.version(),false).path("items").size();
        // 另增一条客户整轨文字，只标明原集依据。禁止用原集判定时序、训练通过或人工投票。
        var item=new Labels.Segment(0,check.duration(),check.reference(),"unknown","unknown",
                "核对原集文字 · 整段原声，仅作识别参考","transcribed",List.of());
        labels.edit(check.id(),new Labels.Edit(check.version(),index,item,null,null,null,null,null,"reference"));
        return new Saved(check.id(),check.version()+1,index,false);
    }
}
