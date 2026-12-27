package cn.voicelab.reports.inspection;

import cn.voicelab.reports.Reports;
import cn.voicelab.jobs.Plan;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import static cn.voicelab.common.Problem.require;

/** 同时记录原始投递与报告中的逻辑列。引用 A 可能来自旧批次的其他列，不能用屏幕列名反推。 */
final class DeliveryIndex {
    record Original(String job,String slot,String sample,int round,String target,String status,Long listening){}
    record Evidence(String run,String source,String sourceSlot,String target,String version,String status,String verdict,
                    Long listening,Reports.Reading reading){}
    record Pair(Evidence a,Evidence candidate,String original){}
    private final Map<String,Original> runs=new HashMap<>();
    private final Map<?,?> names;
    private final Plan plan;
    private final String job,candidate;
    private final List<Reports.Reading> left,right;
    DeliveryIndex(JdbcTemplate db,Map<String,Object> report){
        plan=(Plan)report.get("plan");
        job=(String)report.get("id");
        candidate=(String)report.get("candidate");
        names=(Map<?,?>)report.get("names");
        left=Reports.readings(report,0);
        right=Boolean.TRUE.equals(report.get("paired"))?Reports.readings(report,1):List.of();
        var ids=new LinkedHashSet<String>();
        for(var item:(List<?>)report.get("rows")){
            var row=(Reports.Row)item;
            if(row.a()!=null)ids.add(row.a().id());
            if(row.b()!=null)ids.add(row.b().id());
        }
        if(ids.isEmpty())return;
        db.query("""
            SELECT r.id,r.job_id,r.slot,r.sample_id,r.round_no,r.target_id,r.status,
                (SELECT MAX(v.id) FROM vl_review v WHERE v.run_id=r.id) listening
            FROM vl_run r WHERE r.reused_id IS NULL AND r.id IN (
            """+String.join(",",Collections.nCopies(ids.size(),"?"))+")",rs->{
            runs.put(rs.getString(1),new Original(rs.getString(2),rs.getString(3),rs.getString(4),
                    rs.getInt(5),rs.getString(6),rs.getString(7),rs.getObject(8,Long.class)));
        },ids.toArray());
        require(runs.size()==ids.size(),"原始投递不完整，不能冻结证据");
    }
    private Evidence evidence(Reports.Row row,Reports.Take take,Reports.Reading reading,String slot){
        if(take==null)return new Evidence("","","","","","MISSING","",null,reading);
        var run=runs.get(take.id());
        boolean basis=!plan.basis().isBlank();
        boolean imported=basis&&"A".equals(slot);
        String sourceSlot=imported?plan.basisSlot():slot;
        int index=basis?0:slot.charAt(0)-'A';
        require(sourceSlot.equals(take.slot())&&sourceSlot.equals(run.slot())
                &&(imported||index<plan.targets().size()&&plan.targets().get(index).equals(run.target())),
                "原始投递、计划版本与所选列不一致");
        require(reading.reused()==!job.equals(run.job()),"引用标志和原始投递不一致");
        require(take.id().equals(reading.id())&&run.sample().equals(row.sample())&&run.round()==row.round()&&run.target().equals(take.target())
                &&run.status().equals(take.status()),"原始投递与报告题次或版本不一致");
        return new Evidence(take.id(),run.job(),run.slot(),run.target(),Objects.toString(names.get(take.target()),""),
                run.status(),take.result()==null?"":take.result().verdict(),run.listening(),reading);
    }
    Pair pair(Reports.Row row,int index){
        return new Pair(evidence(row,row.a(),left.get(index),"A"),
                right.isEmpty()?null:evidence(row,row.b(),right.get(index),candidate),row.change());
    }
}
