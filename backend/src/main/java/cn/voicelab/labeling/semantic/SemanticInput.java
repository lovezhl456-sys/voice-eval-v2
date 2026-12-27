package cn.voicelab.labeling.semantic;

import cn.voicelab.common.Json;
import cn.voicelab.labeling.*;
import cn.voicelab.labeling.queue.ScopeEvidence;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 先由转题服务计算可用选区，再取同版主轨的文字。对侧、备注、旧文本和预期均不可作为模型输入。 */
@Service
public final class SemanticInput {
    private final BatchCases cases;
    private final JdbcTemplate db;
    public SemanticInput(BatchCases cases,JdbcTemplate db){this.cases=cases;this.db=db;}
    public record Pin(String id,int version,int index,String key){}
    public record Passage(int index,int startMs,int endMs,String text,boolean checked){}
    public record Source(Pin pin,String name,String split,String track,String linked,String checkedBy,
                         LabelCases.Request request,LabelCases.Preview preview,boolean reply,List<Passage> passages,
                         ScopeEvidence.Coverage coverage,List<String> warnings,String blocked){}
    public record Missing(String id,int version,String name,String why){}
    public record Selection(List<Source> rows,List<Missing> missing,Map<String,Source> alternatives){}
    private record Document(JsonNode data,JsonNode prior,int version){}

    private Document document(String id,int version){
        return db.queryForObject("""
          SELECT a.payload,p.payload,t.output_version FROM vl_annotation a
          LEFT JOIN vl_label_task t ON t.id=a.payload->>'$.proposal' AND t.annotation_id=a.id AND t.state='COMPLETED'
          LEFT JOIN vl_annotation p ON p.id=a.id AND p.version=t.output_version AND p.kind='annotation'
          WHERE a.id=? AND a.version=? AND a.kind='annotation'
          """,(rs,i)->new Document(Json.parse(rs.getString(1)),rs.getString(2)==null?null:Json.parse(rs.getString(2)),
                rs.getInt(3)),id,version);
    }
    public Selection prepare(List<LabelTasks.Entry> entries){
        require(entries!=null&&!entries.isEmpty()&&entries.size()<=100,"请选择 1 至 100 份时序录音");
        var ids=new HashSet<String>();
        for(var entry:entries)require(entry!=null&&entry.id()!=null&&ids.add(entry.id()),"请核对选择的录音");
        var rows=new ArrayList<Source>();
        var alternatives=new HashMap<String,Source>();
        var missing=new ArrayList<Missing>();
        for(int i=0;i<entries.size();i+=20){
            var group=entries.subList(i,Math.min(i+20,entries.size()));
            var docs=new HashMap<String,Document>();
            var waits=new LinkedHashMap<String,Map<Integer,Source>>();
            for(var c:cases.preview(new BatchCases.Query(group,"timing",false,null,false))){
                if(c.preview()==null){
                    missing.add(new Missing(c.id(),c.version(),c.title(),c.notice()));
                    continue;
                }
                require(rows.size()<200,"选中超过 200 道题，请缩小范围");
                var doc=docs.computeIfAbsent(c.id(),k->document(k,c.version()));
                var source=project(c,doc.data(),doc.prior(),doc.version());
                rows.add(source);
                if(source.linked().isEmpty()&&"WAIT".equals(c.preview().action())&&!source.reply())
                    waits.computeIfAbsent(c.id(),k->new HashMap<>()).put(c.index(),source);
            }
            // 只为未转过题的等待点提供同选区的另一种要求。已有用例仍按其原动作、范围和版本回放。
            if(!waits.isEmpty()){
                var refs=group.stream().filter(e->waits.containsKey(e.id())).toList();
                for(var c:cases.preview(new BatchCases.Query(refs,"timing",true,null,false))){
                    var original=waits.get(c.id()).get(c.index());
                    if(original==null||c.preview()==null||!c.linked().isEmpty())continue;
                    var doc=docs.get(c.id());
                    var option=project(c,doc.data(),doc.prior(),doc.version());
                    if(option.reply()&&original.preview().clip().equals(option.preview().clip())&&original.passages().equals(option.passages()))
                        alternatives.put(original.pin().key(),option);
                }
            }
        }
        return new Selection(rows,missing,alternatives);
    }
    public List<Source> verify(List<Pin> pins){
        require(pins!=null&&!pins.isEmpty()&&pins.size()<=100,"每批最多 100 道题");
        var refs=new LinkedHashSet<LabelTasks.Entry>();
        var unique=new HashSet<String>();
        for(var p:pins){
            require(p!=null&&p.id()!=null&&p.key()!=null&&unique.add(p.key()),"选择的题目重复或缺少依据");
            refs.add(new LabelTasks.Entry(p.id(),p.version()));
        }
        var verified=new HashMap<Pin,Source>();
        var selection=prepare(List.copyOf(refs));
        for(var x:selection.rows())verified.put(x.pin(),x);
        for(var x:selection.alternatives().values())verified.put(x.pin(),x);
        require(verified.keySet().containsAll(pins),"原标注、选区或复核结果已变化，请重新核对");
        return pins.stream().map(verified::get).toList();
    }
    static Source project(BatchCases.Choice c,JsonNode doc,JsonNode prior,int original){
        var r=c.request();var p=c.preview();
        int from=r.fromMs(),to=r.toMs();
        var evidence=ScopeEvidence.inspect(doc,c.version(),prior,original,from,to);
        var warnings=new LinkedHashSet<String>();
        if(evidence.needsReview())warnings.add("选区内有转写或时序提示");
        var parts=new ArrayList<Passage>();
        boolean hit=false;
        int i=-1;
        for(var item:doc.path("items")){
            i++;
            int a=item.path("startMs").asInt(),b=item.path("endMs").asInt();
            if(b<=from||a>=to||"excluded".equals(item.path("status").asText()))continue;
            String text=item.path("text").asText("").strip();
            if(a<from||b>to||a>=b||item.path("textFromMs").asInt(a)<from||item.path("textToMs").asInt(b)>to){
                warnings.add("跨选区的片段未取文字");continue;
            }
            if(text.isBlank()){warnings.add("有片段缺少转写");continue;}
            if(prior!=null&&doc.path("track").equals(prior.path("track"))&&doc.path("proposal").equals(item.path("suggestion"))){
                var old=prior.path("items").path(item.path("suggestionIndex").asInt(-1));
                if(text.equals(old.path("text").asText("").strip())&&(old.path("startMs").asInt()<from||old.path("endMs").asInt()>to)){
                    warnings.add("转写原始范围超出选区，已排除");continue;
                }
            }
            if(i==c.index())hit=true;
            parts.add(new Passage(i,a,b,text,ScopeEvidence.textConfirmed(item)));
        }
        parts.sort(Comparator.comparingInt(Passage::startMs));
        if(parts.stream().anyMatch(x->!x.checked()))warnings.add("转写未逐字确认，需听原声");
        String blocked="";
        if(!hit)blocked="时序片段缺少选区内的完整文字，请先校对";
        else if(parts.size()>24||parts.stream().mapToInt(x->x.text().length()).sum()>2400||
                parts.stream().anyMatch(x->x.text().length()>1200||x.text().chars().anyMatch(Character::isISOControl)))
            blocked="转写过长或包含控制字符，请人工核对";
        boolean reply="REPLY".equals(p.action())||"WAIT".equals(p.action())&&p.waitMode().startsWith("reply");
        String track=doc.path("track").asText();
        // 新题入库后关联号变化，但同一选区的语义依据不变。
        String key=Json.digest(Arrays.asList("semantic-1",c.id(),c.version(),c.index(),track,p.clip(),from,to,
                p.action(),p.startMs(),p.endMs(),p.waitMode(),p.resumeEndMs(),p.captureReply(),r.finishPending(),
                p.expected(),p.instruction(),parts));
        return new Source(new Pin(c.id(),c.version(),c.index(),key),c.title(),doc.path("split").asText(),track,
                c.linked(),c.reviewer(),r,p,reply,List.copyOf(parts),evidence,List.copyOf(warnings),blocked);
    }
}
