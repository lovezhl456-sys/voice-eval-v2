package cn.voicelab.labeling;

import cn.voicelab.common.*;
import cn.voicelab.library.Library;
import cn.voicelab.library.Sample;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

// 仅组织已确认的输入，所有转题仍由单题服务复核版本、授权、同源关系和签名。
@Service
public class BatchCases {
    public record Query(List<LabelTasks.Entry> entries,String purpose,boolean requireReply,Map<String,List<Integer>> positions,boolean captureReply){
        Query(List<LabelTasks.Entry> entries,String purpose,boolean requireReply){
            this(entries,purpose,requireReply,null,false);
        }
    }
    public record Waiting(String id,int version,int index,String sample){}
    public record Choice(String id,int version,String title,int index,String reviewer,String reference,
                         String linked,LabelCases.Request request,LabelCases.Preview preview,String notice){}
    public record Selection(String id,LabelCases.Save data){}
    public record Result(String id,int index,String sample,String title,boolean existing,String notice){}
    private record Prior(int position,String sample,int from,int to){}
    private final Labels labels;
    private final LabelCases cases;
    private final Library library;
    private final JdbcTemplate db;
    public BatchCases(Labels labels,LabelCases cases,Library library,JdbcTemplate db){
        this.labels=labels;this.cases=cases;this.library=library;this.db=db;
    }

    public List<Choice> preview(Query query){
        require(query!=null&&query.entries()!=null&&!query.entries().isEmpty()&&query.entries().size()<=20,
                "每次预览 1 至 20 份录音");
        require("text".equals(query.purpose())||"timing".equals(query.purpose()),"请选择时序或转写");
        require(!query.requireReply()||"timing".equals(query.purpose()),"识别题不判断接话");
        require(!query.captureReply()||"timing".equals(query.purpose()),"识别题不延长收音");
        if(query.positions()!=null)require("text".equals(query.purpose())&&query.entries().size()==query.positions().size(),
                "请逐份指定本次已确认的转写片段");
        var result=new ArrayList<Choice>();
        var ids=new HashSet<String>();
        for(var ref:query.entries()){
            require(ref!=null&&ref.id()!=null&&ids.add(ref.id()),"请选择不同的录音");
            String title="";
            try{
                var doc=labels.get(ref.id(),0,false);
                title=doc.path("title").asText();
                require(doc.path("version").asInt()==ref.version(),"标注已有新版本，请重新勾选");
                require(!doc.path("allowed").asBoolean()&&Set.of("evaluation","dev","holdout").contains(doc.path("split").asText()),
                        "训练材料不能用于评测");
                var matches=new ArrayList<Integer>();
                var items=doc.path("items");
                if(query.positions()!=null){
                    var subset=query.positions().get(ref.id());
                    require(subset!=null&&!subset.isEmpty()&&subset.size()<=100&&new HashSet<>(subset).size()==subset.size(),
                            "请指定本次确认的 1 至 100 个不同转写片段");
                    for(Integer i:subset){
                        require(i!=null&&i>=0&&i<items.size()&&ReviewScope.has(items.path(i),"text"),"所选原话未确认或版本已改变");
                        matches.add(i);
                    }
                }else for(int i=0;i<items.size();i++)if(ReviewScope.has(items.path(i),query.purpose()))matches.add(i);
                require(!matches.isEmpty(),"text".equals(query.purpose())?"尚未确认原话":"尚未确认时序和助手动作");
                var prior=new HashMap<Integer,List<Prior>>();
                db.query("""
                    SELECT c.position_no,c.sample_id,c.start_ms,c.end_ms FROM vl_label_case c
                    JOIN vl_sample s ON s.id=c.sample_id
                    WHERE c.annotation_id=? AND c.version=? AND
                      (JSON_UNQUOTE(JSON_EXTRACT(s.spec->>'$.rule','$.labelEvent.action'))='ASR')=?
                    ORDER BY c.created DESC,c.sample_id
                    """,r->{
                        var p=new Prior(r.getInt(1),r.getString(2),r.getInt(3),r.getInt(4));
                        prior.computeIfAbsent(p.position(),k->new ArrayList<>()).add(p);
                    },ref.id(),ref.version(),"text".equals(query.purpose()));
                int count=matches.stream().mapToInt(i->Math.max(1,prior.getOrDefault(i,List.of()).size())).sum();
                require(count<=100,"本录音超过 100 个候选，请逐段选择");
                for(int i:matches){
                    var linked=prior.get(i);
                    if(linked==null)result.add(choice(ref,doc,i,query,null));
                    else{
                        // 同一选区已加过接话要求时优先沿用，避免用旧等待题派生重复候选。
                        var unique=new LinkedHashMap<String,Choice>();
                        for(var item:linked){
                            Choice c=choice(ref,doc,i,query,item);
                            if(!query.requireReply()&&!query.captureReply()||c.preview()==null){result.add(c);continue;}
                            var req=c.request();
                            String key=Json.digest(Arrays.asList(req.fromMs(),req.toMs(),req.waitMode(),req.resumeEndMs(),
                                    req.expected(),req.instruction(),req.captureReply(),req.finishPending()));
                            unique.merge(key,c,(a,b)->a.linked().isEmpty()?b:a);
                        }
                        result.addAll(unique.values());
                    }
                }
            }catch(Problem problem){
                result.add(new Choice(ref.id(),ref.version(),title,-1,"","","",null,null,problem.getMessage()));
            }
        }
        return result;
    }

    // 列表只用已保存的片段及动作还原语义依据。无转题签名，核准前仍须经完整预览复查。
    public static Choice recorded(String id,int version,int index,int from,int to,Sample sample,JsonNode doc){
        var item=doc.path("items").path(index);
        var spec=sample.spec();
        var event=Json.parse(spec.rule()).path("labelEvent");
        String action=event.path("action").asText();
        int start=event.path("start").asInt(-1),end=event.path("end").asInt(-1);
        require(ReviewScope.has(item,"timing")&&action.equals(item.path("action").asText())
                &&Set.of("REPLY","WAIT").contains(action)&&start>=0&&end>=start&&from>=0
                &&start+from==item.path("endMs").asInt(-1)
                &&end+from==item.path("WAIT".equals(action)?"untilMs":"endMs").asInt(-1)
                &&to-from==spec.durationMs()&&spec.clips().size()==1,"选区或原动作与实际用例不同");
        var r=CaseProposal.existing(version,index,"timing",sample,from,to);
        var p=new LabelCases.Preview(sample.title(),action,start,end,to-from,r.expected(),r.instruction(),
                spec.clips().getFirst(),"",Objects.toString(r.waitMode(),""),r.resumeEndMs()==null?null:r.resumeEndMs()-from,
                r.captureReply(),null);
        return new Choice(id,version,sample.title(),index,"","",sample.id(),r,p,"");
    }

    private Choice choice(LabelTasks.Entry ref,JsonNode doc,int i,Query query,Prior linked){
        String purpose=query.purpose();
        String title=doc.path("title").asText();
        try{
            var request=linked==null?CaseProposal.suggest(doc,i,purpose):CaseProposal.existing(ref.version(),i,purpose,
                    library.get(linked.sample()),linked.from(),linked.to());
            if(query.requireReply()&&request.waitMode()!=null&&!request.waitMode().startsWith("reply")){
                // 已有等待题保留原题和选区。追加的接话要求必须作为另一题重新预览和保存。
                request=new LabelCases.Request(request.version(),i,request.fromMs(),request.toMs(),
                        request.title().codePointCount(0,request.title().length())<=150?request.title()+" · 续说后接话":request.title(),
                        request.expected(),request.instruction(),purpose,request.resumeEndMs()==null?"reply":"replyConfirmed",request.resumeEndMs(),false,null);
                linked=null;
            }
            var item=doc.path("items").path(i);
            if(query.captureReply()&&!request.captureReply()&&("REPLY".equals(item.path("action").asText())
                    ||request.waitMode()!=null&&request.waitMode().startsWith("reply"))){
                request=request.withCapture();
                linked=null;
            }
            var preview=cases.preview(ref.id(),request);
            return new Choice(ref.id(),ref.version(),title,i,item.path("reviewSources").path(purpose).asText("unspecified"),
                    "text".equals(purpose)?item.path("text").asText():"",linked==null?"":linked.sample(),request,preview,"");
        }catch(Problem problem){
            return new Choice(ref.id(),ref.version(),title,i,"","","",null,null,problem.getMessage());
        }
    }

    // 从复听页按原用例定位。只增强所选的等待事件，不能夹带该录音的其他确认点或其他裁剪。
    public List<Choice> followUp(List<Waiting> entries){
        return variant(entries,false);
    }
    public List<Choice> capture(List<Waiting> entries){
        return variant(entries,true);
    }
    private List<Choice> variant(List<Waiting> entries,boolean capture){
        require(entries!=null&&!entries.isEmpty()&&entries.size()<=20,"请一次选择 1 至 20 道原题");
        var result=new ArrayList<Choice>();
        var seen=new HashSet<String>();
        for(var entry:entries){
            require(entry!=null&&entry.id()!=null&&entry.version()>0&&entry.index()>=0&&entry.sample()!=null&&
                    seen.add(entry.sample()),"原用例缺失或重复，请重新选择");
            String title="";
            try{
                var doc=labels.get(entry.id(),0,false);
                title=doc.path("title").asText();
                require(doc.path("version").asInt()==entry.version(),"标注已有新版本，请回查原始标注");
                var item=doc.path("items").path(entry.index());
                require(ReviewScope.has(item,"timing"),"须先确认题目的时序和动作");
                var priors=db.query("""
                    SELECT position_no,sample_id,start_ms,end_ms FROM vl_label_case
                    WHERE annotation_id=? AND version=? AND position_no=? AND sample_id=?
                    """,(r,n)->new Prior(r.getInt(1),r.getString(2),r.getInt(3),r.getInt(4)),
                        entry.id(),entry.version(),entry.index(),entry.sample());
                require(priors.size()==1,"没有找到对应的原始选区，请重新选择");
                var sample=library.get(entry.sample());
                var event=Json.parse(sample.spec().rule()).path("labelEvent");
                String action=event.path("action").asText();
                require(action.equals(item.path("action").asText()),"原题与已确认的动作不一致");
                if(capture)require(!event.path("captureReply").asBoolean()&&("REPLY".equals(action)||
                        "WAIT".equals(action)&&event.path("requireReply").asBoolean()),"请选取需要回答且尚未延长收音的用例");
                else require("WAIT".equals(action)&&!event.path("requireReply").asBoolean(),"请选取尚未要求接话的等待题");
                var ref=new LabelTasks.Entry(entry.id(),entry.version());
                var c=choice(ref,doc,entry.index(),new Query(List.of(ref),"timing",!capture,null,capture),priors.getFirst());
                if(c.preview()!=null)
                    require(sample.spec().clips().equals(List.of(c.preview().clip())),"原选区音频不一致，请回查原始标注");
                result.add(c);
            }catch(Problem problem){
                result.add(new Choice(entry.id(),entry.version(),title,entry.index(),"","","",null,null,problem.getMessage()));
            }
        }
        return result;
    }

    public List<Result> save(List<Selection> selections){
        require(selections!=null&&!selections.isEmpty()&&selections.size()<=20,"每次保存 1 至 20 条用例");
        var keys=new HashSet<List<String>>();
        for(var s:selections)require(s!=null&&s.id()!=null&&s.data()!=null&&s.data().request()!=null&&s.data().signature()!=null&&
                keys.add(List.of(s.id(),s.data().signature())),"请提交已预览且不重复的用例");
        var result=new ArrayList<Result>();
        // 每条独立事务。出现争议、版本冲突或权限变化时只阻止相应项，重试仍只关联一次。
        for(var s:selections){
            try{
                var saved=cases.save(s.id(),s.data());
                result.add(new Result(s.id(),s.data().request().index(),saved.sample().id(),saved.sample().title(),saved.existing(),""));
            }catch(Problem problem){
                result.add(new Result(s.id(),s.data().request().index(),"","",false,problem.getMessage()));
            }
        }
        return result;
    }
}
