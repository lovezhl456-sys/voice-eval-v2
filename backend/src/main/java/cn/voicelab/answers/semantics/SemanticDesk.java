package cn.voicelab.answers.semantics;

import cn.voicelab.common.*;
import cn.voicelab.answers.inspection.InspectionReviews;
import cn.voicelab.labeling.*;
import cn.voicelab.labeling.semantic.SemanticInput;
import cn.voicelab.labeling.semantic.SemanticInput.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import static cn.voicelab.common.Problem.require;

@Service
public final class SemanticDesk {
    private final SemanticInput input;
    private final SemanticRecords records;
    private final LabelCases cases;
    private final InspectionReviews reviews;
    private final TransactionTemplate tx;
    SemanticDesk(SemanticInput input,SemanticRecords records,LabelCases cases,InspectionReviews reviews,TransactionTemplate tx){
        this.input=input;this.records=records;this.cases=cases;this.reviews=reviews;this.tx=tx;
    }
    record Row(Source source,Source alternative,SemanticRecords.Attempt task,List<SemanticRecords.Edition> versions,InspectionReviews.Active active){}
    public Object read(List<LabelTasks.Entry> entries){
        var selection=input.prepare(entries);
        var latest=records.latest(selection.rows());
        var variants=records.latest(List.copyOf(selection.alternatives().values()));
        var rows=new ArrayList<Row>();
        for(var x:selection.rows()){
            var other=selection.alternatives().get(x.pin().key());
            var current=latest.get(x.pin().key());
            var alternate=other==null?null:variants.get(other.pin().key());
            boolean useOther=alternate!=null&&(current==null||alternate.created().compareTo(current.created())>0);
            var selected=useOther?other:x;
            rows.add(new Row(selected,current==null&&alternate==null?other:null,useOther?alternate:current,
                    records.versions(selected.pin().key()),reviews.active(selected.linked())));
        }
        return Map.of("rows",rows,"missing",selection.missing());
    }
    public Object history(String key){return Map.of("attempts",records.attempts(List.of(key),true),"versions",records.versions(key));}
    public record Approval(Pin pin,int revision,int rubric,Integer attempt,SemanticRules.Draft draft,String reviewer,
                           boolean heard,boolean confirmed,boolean append){}
    public record Published(String sample,boolean reused,int revision,Integer rubric,boolean duplicate){}
    public synchronized Published publish(Approval a){
        require(a!=null&&a.pin()!=null&&a.heard()&&a.confirmed(),"请复听原声并亲自核准本题");
        String who=Problem.label(a.reviewer(),50,"核准人");
        var x=input.verify(List.of(a.pin())).getFirst();
        var checked=SemanticRules.inspect(x,a.draft(),true);
        String key=x.pin().key();
        var d=a.draft();
        String token=Json.digest(Arrays.asList(key,a.revision(),a.rubric(),a.attempt(),who,d.rubric(),new TreeMap<>(d.quotes())));
        var last=records.latest(List.of(x)).get(key);
        require(last==null?a.attempt()==null:Objects.equals(last.attempt(),a.attempt())&&!SemanticRecords.active(last.state()),
                "草稿状态已变化，请重新核对来源");
        return tx.execute(status->{
            var previous=records.duplicate(key,token);
            if(previous!=null)return new Published(previous.sample(),true,previous.revision(),previous.rubric(),true);
            require(a.revision()==records.revision(key),"人工版本已变化，请重新打开当前题目");
            var saved=cases.save(a.pin().id(),new LabelCases.Save(x.request(),x.preview().signature()));
            var sample=saved.sample();
            require(x.linked().isEmpty()||sample.id().equals(x.linked()),"保存后不是同一用例，已撤销本次转题");
            Integer rubric=null;
            if(x.reply()){
                require(a.rubric()==0||a.append(),"该题已有人工要点，请检查后明确选择追加修订");
                rubric=reviews.append(sample.id(),sample.fingerprint(),1,a.rubric(),d.rubric());
            }
            records.record(x.pin(),a.revision()+1,sample.id(),sample.fingerprint(),who,a.attempt(),rubric,token,checked);
            return new Published(sample.id(),saved.existing(),a.revision()+1,rubric,false);
        });
    }
}
