package cn.voicelab.reports.inspection;

import cn.voicelab.answers.inspection.PlanningEvidence;
import cn.voicelab.common.Json;
import cn.voicelab.jobs.Plan;
import cn.voicelab.library.InputIdentity;
import cn.voicelab.library.Library;
import cn.voicelab.library.Sample;
import cn.voicelab.reports.BatchSource;
import cn.voicelab.reports.Reports;
import cn.voicelab.systems.Targets;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

/** 历史只提供原判和可核查的投递身份。候选任务的实际进度单独按需读取。 */
@Service
public class PlanReference {
    public record Call(String run,String source,String slot,String target,String input,String status,String verdict,
                       boolean audio,boolean reused,boolean invalidAnswer){}
    public record Row(String sample,String fingerprint,int round,String group,Call a,Call b,
                      String change,String behavior,String reason){}
    public record View(String id,String candidate,boolean paired,String mode,String routeHash,String rules,
                       String status,String basis,List<String> targets,int repeats,List<Row> rows,
                       InspectionHistory.History lineage,String revision){}
    public record Progress(String job,String status,int total,int finished,int priced,BigDecimal known){}
    private final Reports reports;
    private final InspectionHistory history;
    private final PlanningEvidence evidence;
    private final Library library;
    private final Targets targets;
    private final JdbcTemplate db;
    public PlanReference(Reports reports,InspectionHistory history,PlanningEvidence evidence,
                         Library library,Targets targets,JdbcTemplate db){
        this.reports=reports;this.history=history;this.evidence=evidence;
        this.library=library;this.targets=targets;this.db=db;
    }

    private Call call(DeliveryIndex.Evidence e,Reports.Take take,PlanningEvidence.Cue cue,
                      Sample sample,String mode,Map<String,String> engines){
        if(take==null||e==null)return null;
        var engine=engines.computeIfAbsent(e.target(),id->targets.get(id).kind());
        return new Call(e.run(),e.source(),e.sourceSlot(),e.target(),InputIdentity.key(sample.spec(),sample.mode(),mode,engine),
                e.status(),e.verdict(),take.assistant()!=null&&!take.assistant().isBlank(),
                e.reading().reused(),cue!=null&&cue.invalidAnswer());
    }

    // 首轮证明只保留当前父链。旁支补跑及后续批次不参与本次推导。
    static InspectionHistory.History ancestry(InspectionHistory.History all,String id){
        var table=new HashMap<String,InspectionHistory.Row>();
        for(var item:all.batches())table.put(item.id(),item);
        var keys=new LinkedHashSet<String>();
        String cursor=id;
        while(table.containsKey(cursor)&&keys.add(cursor))cursor=table.get(cursor).parent();
        boolean broken=cursor!=null&&!cursor.isBlank()&&!"null".equals(cursor);
        return new InspectionHistory.History(keys.stream().map(table::get).toList(),
                all.attempts().stream().filter(a->keys.contains(a.job())).toList(),all.truncated()||broken);
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public View read(String id,String candidate){
        require(Verification.id(id)&&candidate.matches("[B-E]"),"请核对历史批次和候选列");
        var report=reports.report(id,candidate);
        var p=(Plan)report.get("plan");
        require("FIXED".equals(p.scope()),"请选择固定回放的历史报告");
        var index=new DeliveryIndex(db,report);
        var rows=((List<?>)report.get("rows")).stream().map(Reports.Row.class::cast).toList();
        require(!rows.isEmpty(),"没有可核对的历史题次");
        var ids=new LinkedHashSet<String>();
        for(var row:rows){
            for(var t:Arrays.asList(row.a(),row.b()))
                if(t!=null&&Set.of("DONE","FAILED").contains(t.status()))ids.add(t.id());
        }
        var cues=evidence.existing(ids);
        var samples=new HashMap<String,Sample>();
        for(var s:library.ordered(p.samples()))samples.put(s.id(),s);
        var engines=new HashMap<String,String>();
        var out=new ArrayList<Row>();
        var proof=new ArrayList<Object>();
        for(var r:rows){
            var sample=samples.get(r.sample());
            require(sample!=null&&sample.fingerprint().equals(r.fingerprint()),"题目指纹与原批次不一致");
            var pair=index.pair(r,out.size());
            var a=r.a()==null?null:cues.get(r.a().id());
            var b=r.b()==null?null:cues.get(r.b().id());
            var reading=pair.candidate()==null?null:pair.candidate().reading();
            String group=b!=null?b.type():a!=null?a.type():"";
            out.add(new Row(r.sample(),r.fingerprint(),r.round(),group,
                    call(pair.a(),r.a(),a,sample,p.mode(),engines),call(pair.candidate(),r.b(),b,sample,p.mode(),engines),
                    pair.original(),reading==null?null:reading.change(),reading==null?null:reading.reason()));
            proof.add(Arrays.asList(pair,a,b));
        }
        var lineage=ancestry(history.history(id),id);
        String revision=Json.digest(List.of("reference-1",id,p.signature(),candidate,report.get("status"),lineage,proof,out));
        return new View(id,candidate,Boolean.TRUE.equals(report.get("paired")),p.mode(),p.routeHash(),p.rules(),
                (String)report.get("status"),p.basis(),p.targets(),p.repeats(),out,lineage,revision);
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Progress progress(String id){
        require(Verification.id(id),"请核对来源任务");
        var tasks=db.queryForList("SELECT status,total FROM vl_job WHERE id=? AND scope='FIXED'",id);
        require(tasks.size()==1,"未找到来源固定任务");
        var task=tasks.getFirst();
        var expenses=db.query("""
            SELECT result FROM vl_run WHERE job_id=? AND reused_id IS NULL AND status IN ('DONE','FAILED')
            """,(rs,n)->rs.getString(1)==null?null:BatchSource.observedCost(rs.getString(1)),id);
        var known=expenses.stream().filter(Objects::nonNull).map(BigDecimal::valueOf).toList();
        return new Progress(id,(String)task.get("status"),((Number)task.get("total")).intValue(),
                expenses.size(),known.size(),known.isEmpty()?null:known.stream().reduce(BigDecimal.ZERO,BigDecimal::add));
    }
}
