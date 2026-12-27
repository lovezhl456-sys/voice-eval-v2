package cn.voicelab.regression;

import cn.voicelab.common.*;
import cn.voicelab.jobs.*;
import cn.voicelab.library.Library;
import cn.voicelab.library.Suites;
import org.springframework.beans.factory.annotation.Value;
import cn.voicelab.reports.Comparisons;
import cn.voicelab.reports.BatchSource.Line;
import cn.voicelab.systems.Targets;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.math.BigDecimal;
import java.util.*;
import static cn.voicelab.common.Problem.require;

@Service
public class RegressionSpec {
    public record Settings(String name,String mode,List<String> samples,int repeats,List<String> targets,
                           Line baseline,boolean rerun,Comparisons.Gate gate,CalendarRule calendar,
                           String suite,Integer suiteVersion) {
        Settings forVersion(String target){
            return new Settings(name,mode,samples,repeats,List.of(target),baseline,rerun,gate,calendar,suite,suiteVersion);
        }
    }
    public record Save(String id,int revision,Settings settings,String signature) {}
    public record Definition(Settings settings,String signature,String scope,String route,String rules,
           String baselineName,List<String> versions,int total,int referenced,BigDecimal estimate,boolean external,
           boolean canGrant,List<String> disclosure,List<String> fingerprints) {}
    public record Preview(Definition definition,List<Long> upcoming) {}
    record Prepared(Definition definition,List<Plan> jobs) {}
    private record Basis(String target,String name,Plan plan) {}

    private final JdbcTemplate db;
    private final Targets targets;
    private final Planner planner;
    private final Library library;
    private final Suites suites;
    private final boolean benchmarks;
    RegressionSpec(JdbcTemplate db,Targets targets,Planner planner,Library library,Suites suites,@Value("${voice.benchmarks}") boolean benchmarks){
        this.suites=suites;this.benchmarks=benchmarks;
        this.db=db;this.targets=targets;this.planner=planner;this.library=library;
    }

    public Preview preview(Settings s){
        var spec=prepare(s,true).definition();
        return new Preview(spec,spec.settings().calendar().preview(System.currentTimeMillis()));
    }
    String label(String id){
        var t=targets.get(id);
        return t.name()+" · "+t.revision();
    }
    private Basis baseline(Settings s){
        var b=s.baseline();
        if(b==null){
            require(!s.rerun()&&s.targets().size()==1,"首次采集只选一个系统，完成后指定基线");
            return null;
        }
        require(b.job()!=null&&b.slot()!=null&&b.slot().matches("[A-E]"),"请指定原批次和基线版本");
        var p=planner.get(b.job());
        require("FIXED".equals(p.scope())&&p.mode().equals(s.mode())&&p.repeats()==s.repeats(),
                "基线必须是相同线路和遍数的固定评测");
        String state=db.queryForObject("SELECT status FROM vl_job WHERE id=?",String.class,b.job());
        require(Set.of("COMPLETED","PARTIAL").contains(state),"基线尚未完成，请先核对原任务");
        var keys=new HashSet<String>();
        var systems=new HashSet<String>();
        db.query("SELECT sample_id,round_no,target_id,status FROM vl_run WHERE job_id=? AND slot=?",rs->{
            if(Set.of("DONE","FAILED").contains(rs.getString(4))){
                keys.add(rs.getString(1)+"@"+rs.getInt(2));systems.add(rs.getString(3));
            }
        },b.job(),b.slot());
        var missing=new ArrayList<String>();
        for(int i=0;i<s.samples().size();i++)for(int round=1;round<=s.repeats();round++){
            if(!keys.contains(s.samples().get(i)+"@"+round))missing.add("第"+(i+1)+"题第"+round+"遍");
        }
        require(missing.isEmpty(),"基线缺少 "+missing.size()+" 个题次 "+String.join("、",missing.stream().limit(4).toList())+"。请先补跑或更换基线");
        require(systems.size()==1,"无法确定基线系统");
        var target=systems.iterator().next();
        require(!s.rerun()||!s.targets().contains(target),"每轮重跑时，基线与候选必须使用不同版本");
        return new Basis(target,label(target),p);
    }
    private void validateSuite(Settings s){
        if(s.suite()==null||s.suite().isBlank())return;
        var current=suites.all(library.all(benchmarks),benchmarks).stream()
                .filter(g->g.id().equals(s.suite())).findFirst();
        require(current.isPresent()&&!current.get().paused()&&Objects.equals(s.suiteVersion(),current.get().version())
                &&current.get().samples().equals(s.samples()),"来源题集已暂停、已有新修订或题目被更换。请重新选择");
    }

    Prepared prepare(Settings input,boolean saving){
        require(input!=null&&input.mode()!=null&&Set.of("DIRECT","PHONE","PCMA").contains(input.mode()),
                "自动回归仅支持固定录音回放");
        require(input.samples()!=null&&!input.samples().isEmpty()&&input.samples().size()<=400
                &&input.samples().stream().noneMatch(Objects::isNull)&&input.repeats()>=1&&input.repeats()<=10,
                "计划需要 1 至 400 题，每题 1 至 10 遍");
        require(input.targets()!=null&&!input.targets().isEmpty()&&input.targets().size()<=4
                &&new HashSet<>(input.targets()).size()==input.targets().size()&&input.targets().stream().noneMatch(Objects::isNull),
                "请选择 1 至 4 个不同的候选");
        var s=new Settings(Problem.label(input.name(),100,"计划名"),input.mode(),input.samples(),input.repeats(),input.targets(),
                input.baseline(),input.rerun(),Comparisons.validated(input.gate()),
                Objects.requireNonNullElse(input.calendar(),CalendarRule.ONCE).checked(),input.suite(),input.suiteVersion());
        if(saving)validateSuite(s);
        var basis=baseline(s);
        if("TIMING".equals(s.gate().assessment())){
            require(s.targets().stream().noneMatch(id->targets.get(id).localAsr())
                    &&(basis==null||!s.rerun()||!targets.get(basis.target()).localAsr()),
                    "本机原话识别没有时序成绩，请选择内容与时序");
        }
        if(s.calendar().until()!=null&&saving){
            require(s.calendar().next(System.currentTimeMillis())!=null,"有效期内没有可执行排期");
        }
        var inputs=new ArrayList<Plan.Input>();
        if(basis==null||s.rerun()){
            var versions=new ArrayList<String>();
            if(basis!=null)versions.add(basis.target());
            versions.addAll(s.targets());
            inputs.add(new Plan.Input(s.name(),s.mode(),s.samples(),versions,s.repeats(),"","",null));
        }else for(int i=0;i<s.targets().size();i++){
            inputs.add(new Plan.Input(s.name()+" · "+(char)('B'+i),s.mode(),s.samples(),List.of(s.targets().get(i)),
                    s.repeats(),s.baseline().job(),s.baseline().slot(),null));
        }
        var jobs=inputs.stream().map(x->planner.preview(x,false,false)).toList();
        var first=jobs.get(0);
        if(basis!=null&&!s.rerun())require(first.rules().equals(basis.plan().rules())&&first.routeHash().equals(basis.plan().routeHash()),
                "基线采集规则或线路不一致，请重新采集");
        int total=jobs.stream().mapToInt(Plan::total).sum();
        require(total<=2000,"一个回归轮次合计最多执行 2,000 通");
        BigDecimal amount=jobs.stream().map(Plan::estimate).reduce(BigDecimal.ZERO,BigDecimal::add);
        boolean external=jobs.stream().anyMatch(Plan::external);
        boolean grant=external&&jobs.stream().flatMap(p->p.targets().stream()).distinct().map(targets::get)
                .allMatch(t->!t.external()||(!t.needsGptConfirmation()&&!t.kind().equals("SIP")&&t.config().reserve().signum()>0));
        var lines=jobs.stream().flatMap(p->p.disclosure().stream()).distinct().toList();
        var fingerprints=s.samples().stream().map(id->library.get(id).fingerprint()).toList();
        var digest=Json.digest(List.of(s,jobs.stream().map(Plan::signature).toList()));
        var key=Json.digest(List.of(fingerprints.stream().sorted().toList(),s.repeats(),first.routeHash(),first.rules(),s.gate()));
        var spec=new Definition(s,digest,key,first.routeHash(),first.rules(),basis==null?"":basis.name(),
                s.targets().stream().map(this::label).toList(),total,basis==null||s.rerun()?0:s.samples().size()*s.repeats(),
                amount,external,grant,lines,fingerprints);
        return new Prepared(spec,jobs);
    }
}
