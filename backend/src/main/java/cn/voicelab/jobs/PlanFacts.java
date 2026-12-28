package cn.voicelab.jobs;

import cn.voicelab.common.Json;
import cn.voicelab.library.InputIdentity;
import cn.voicelab.library.Sample;
import cn.voicelab.systems.Target;
import cn.voicelab.systems.Targets;
import java.math.BigDecimal;
import java.util.*;
import java.util.stream.IntStream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

/** 只返回已展开的固定安排。省略授权签名、留出凭据、配置、指令和媒体。 */
@Service
public class PlanFacts {
    public record Column(String slot,String target,BigDecimal unit,List<String> inputs){}
    public record Benchmark(boolean available,int matched,List<Integer> missing,List<Integer> extra,List<Integer> seen){}
    public record Holdout(int grouped,int groups,int fresh,int seen,int overlap,int unknownSpeakers,boolean eligible){}
    public record View(String mode,List<String> samples,List<String> fingerprints,List<String> targets,int repeats,
                       String basis,String basisSlot,Plan.Selection selection,String rules,String currentRules,String routeHash,
                       int total,BigDecimal estimate,List<Plan.Step> steps,List<Column> columns,
                       List<PlanOrigins.Origin> basisRuns,List<PlanOrigins.Origin> origins,
                       Benchmark benchmark,Holdout holdout,String revision){}
    private final Planner planner;
    private final Targets targets;
    private final PlanOrigins origins;
    private final HoldoutAudit holdouts;
    private final JdbcTemplate db;
    private final boolean bench;
    public PlanFacts(Planner planner,Targets targets,PlanOrigins origins,HoldoutAudit holdouts,JdbcTemplate db,
                     @Value("${voice.benchmarks}") boolean bench){
        this.planner=planner;this.targets=targets;this.origins=origins;
        this.holdouts=holdouts;this.db=db;this.bench=bench;
    }

    // 题号只在导入时核准的固定基准内有效。以当前库中的用例标识和指纹核对每个位置。
    private Benchmark benchmark(List<Sample> samples){
        Map<Integer,String> canonical=new HashMap<>();
        if(bench)db.query("SELECT original_no,id FROM vl_sample WHERE source='BENCH' AND original_no BETWEEN 1 AND 120",
                rs->{canonical.put(rs.getInt(1),rs.getString(2));});
        String marks=String.join(",",Collections.nCopies(samples.size(),"?"));
        var exposed=new HashSet<>(db.queryForList("SELECT DISTINCT sample_id FROM vl_run WHERE sample_id IN ("+marks+
                ") AND reused_id IS NULL AND status IN ('DONE','FAILED','RUNNING')",String.class,samples.stream().map(Sample::id).toArray()));
        return benchmark(samples,canonical,exposed);
    }

    static Benchmark benchmark(List<Sample> samples,Map<Integer,String> canonical,Set<String> exposed){
        var extra=new ArrayList<Integer>();
        var seen=new ArrayList<Integer>();
        var matched=new HashSet<Integer>();
        for(int i=0;i<samples.size();i++){
            var sample=samples.get(i);
            if(exposed.contains(sample.id()))seen.add(i+1);
            if(!"BENCH".equals(sample.source())||sample.originalNo()==null||sample.fingerprint()==null||
                    sample.fingerprint().isBlank()||!sample.id().equals(canonical.get(sample.originalNo()))||
                    !matched.add(sample.originalNo()))extra.add(i+1);
        }
        var missing=IntStream.rangeClosed(1,120).filter(n->!matched.contains(n)).boxed().toList();
        return new Benchmark(canonical.size()==120,matched.size(),missing,extra,seen);
    }

    static Column column(Target target,String slot,String mode,List<Sample> samples,boolean basis){
        var inputs=samples.stream().map(s->InputIdentity.key(s.spec(),s.mode(),mode,target.kind())).toList();
        return new Column(slot,target.id(),basis?null:target.config().reserve(),inputs);
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public View describe(Plan.Input input){
        var expanded=planner.fixed(input);
        var p=expanded.plan();
        var samples=expanded.samples();
        var links=origins.read(p);
        var columns=new ArrayList<Column>();
        if(!links.basis().isEmpty())
            columns.add(column(targets.get(links.basis().getFirst().target()),"A",p.mode(),samples,true));
        for(var t:expanded.targets())
            columns.add(column(t,String.valueOf((char)('A'+columns.size())),p.mode(),samples,false));
        var exposure=benchmark(samples);
        var audit=holdouts.inspect(p);
        var holdout=audit==null?null:new Holdout(audit.grouped(),audit.groups(),audit.fresh(),audit.seen(),audit.overlap(),
                audit.unknownSpeakers(),!audit.stamp().isEmpty());
        String revision=Json.digest(Arrays.asList("plan-facts-1",p.signature(),exposure,links,audit));
        return new View(p.mode(),p.samples(),samples.stream().map(Sample::fingerprint).toList(),p.targets(),p.repeats(),
                p.basis(),p.basisSlot(),p.selection(),p.rules(),Planner.defaultRules(samples),p.routeHash(),p.total(),p.estimate(),p.steps(),columns,
                links.basis(),links.selected(),exposure,holdout,revision);
    }
}
