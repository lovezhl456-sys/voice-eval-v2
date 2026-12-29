package cn.voicelab.answers.semantics;

import cn.voicelab.labeling.semantic.SemanticInput.*;
import cn.voicelab.labeling.semantic.SourceLinks;
import cn.voicelab.library.Library;
import cn.voicelab.library.Sample;
import java.util.*;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

/** 只返回可定位的依据及状态。核准前重新核验原题，不允许用草稿新增或替换用例。 */
@Service
public final class SemanticLinks {
    private final SourceLinks sources;
    private final SemanticRecords records;
    private final Library library;
    SemanticLinks(SourceLinks sources,SemanticRecords records,Library library){
        this.sources=sources;this.records=records;this.library=library;
    }

    public record Summary(String sample,String fingerprint,String state,Pin pin,boolean warning,boolean gap,
                          boolean draft,Integer attempt,int approved,Integer rubric){}
    public record Reference(String sample,String fingerprint,Pin pin){}

    public List<Summary> summaries(Map<String,Sample> samples){
        var links=sources.read(samples);
        var rows=links.values().stream().map(SourceLinks.Link::source).filter(Objects::nonNull).toList();
        var tasks=records.latest(rows);
        var versions=records.approved(rows);
        var result=new ArrayList<Summary>();
        for(var sample:samples.values()){
            var link=links.get(sample.id());
            var x=link.source();
            var pin=x==null?null:x.pin();
            var task=pin==null?null:tasks.get(pin.key());
            var signed=pin==null?null:versions.get(pin.key());
            if(signed!=null&&(!sample.id().equals(signed.sample())||!sample.fingerprint().equals(signed.fingerprint())))signed=null;
            result.add(new Summary(sample.id(),sample.fingerprint(),link.state(),pin,
                    x!=null&&x.coverage().needsReview(),x!=null&&signed==null&&gap(x,task),
                    task!=null&&task.suggestion()!=null,task==null?null:task.attempt(),
                    signed==null?0:signed.revision(),signed==null?null:signed.rubric()));
        }
        return result;
    }

    // 与语义复核页一致。等待后接话必须查续说片段，不能把有草稿当成证据齐全。
    private static boolean gap(Source x,SemanticRecords.Attempt task){
        if(!x.blocked().isBlank())return true;
        if(task==null)return false;
        var suggestion=task.suggestion();
        if(suggestion==null)return Set.of("UNKNOWN","INVALID","GUARDED","STALE","BUSY","BUDGET").contains(task.state());
        if(!suggestion.draft().gap().isBlank()||!suggestion.missing().isEmpty())return true;
        if(!"WAIT".equals(x.preview().action()))return false;
        int boundary=x.request().fromMs()+x.preview().endMs();
        var later=new HashSet<Integer>();
        for(var p:x.passages())if(p.startMs()>=boundary-120&&p.index()!=x.pin().index())later.add(p.index());
        return suggestion.anchors().values().stream().flatMap(List::stream).noneMatch(a->later.contains(a.index()));
    }

    void check(Reference ref,Source source){
        require(ref!=null&&ref.pin()!=null&&ref.pin().equals(source.pin())&&source.reply()
                &&!source.linked().isBlank()&&source.linked().equals(ref.sample()),"语义依据与原评测用例不符，未生成新题");
        var sample=library.get(source.linked());
        require(sample.fingerprint().equals(ref.fingerprint()),"原题指纹已变化，请重新核对");
        var link=sources.read(Map.of(sample.id(),sample)).get(sample.id());
        require(link.source()!=null&&link.source().pin().equals(ref.pin()),"标注来源已变化或不唯一，请检查原记录");
    }
}
