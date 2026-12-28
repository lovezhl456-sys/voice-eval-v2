package cn.voicelab.reports.inspection;

import cn.voicelab.common.Json;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

/** 批次家族只认明确的补跑关系。相似标题、重算和引用都不构成新采样。 */
@Service
public class InspectionHistory {
    private final JdbcTemplate db;
    public InspectionHistory(JdbcTemplate db){this.db=db;}
    record Row(String id,String title,String status,String moment,String mode,String rules,String routeHash,
               String parent,String basis,String scopeKey,List<String> targets,int questions,int rounds,int planned){}
    record Attempt(String job,String id,String sample,String slot,int round,String target,String status,String verdict){}
    public record History(List<Row> batches,List<Attempt> attempts,boolean truncated){}

    @Transactional(readOnly=true)
    public History catalog(){
        var jobs=db.query("""
            SELECT id,title,status,mode,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%s.%fZ') moment,
              plan->>'$.rules' ruleset,plan->>'$.routeHash' routehash,plan->>'$.selection.job' parent,basis,
              plan->>'$.targets' targets,plan->>'$.samples' samples,plan->>'$.repeats' rounds,total
              FROM vl_job WHERE scope='FIXED' ORDER BY created DESC,id DESC LIMIT 501
            """,(r,n)->{
                var samples=Json.read(r.getString("samples"),String[].class);
                var targets=Json.read(r.getString("targets"),String[].class);
                return new Row(r.getString("id"),r.getString("title"),r.getString("status"),r.getString("moment"),
                        r.getString("mode"),r.getString("ruleset"),r.getString("routehash"),r.getString("parent"),
                        r.getString("basis"),Json.digest(Arrays.asList(samples)),List.of(targets),
                        samples.length,r.getInt("rounds"),r.getInt("total"));
            });
        boolean truncated=jobs.size()>500;
        if(truncated)jobs=jobs.subList(0,500);
        return new History(jobs,List.of(),truncated);
    }

    @Transactional(readOnly=true)
    public History history(String id){
        var catalog=catalog();
        var jobs=catalog.batches();
        boolean truncated=catalog.truncated();
        if(jobs.isEmpty())return catalog;
        String focus=id.isBlank()?jobs.getFirst().id():id;
        require(focus.matches("[a-f0-9-]{36}"),"批次编号无效");
        var family=new HashSet<String>();
        family.add(focus);
        // 同一根下的平行补跑各自保留时间和来源，未被选中的分支不并入本批成绩。
        boolean changed;
        do{
            changed=false;
            for(var j:jobs)if(j.parent()!=null&&!j.parent().isBlank()&&!"null".equals(j.parent())){
                if(family.contains(j.id()))changed|=family.add(j.parent());
                if(family.contains(j.parent()))changed|=family.add(j.id());
            }
        }while(changed);
        String marks=String.join(",",Collections.nCopies(family.size(),"?"));
        var attempts=db.query("""
            SELECT r.job_id,r.id,r.sample_id,r.slot,r.round_no,r.target_id,r.status,r.result->>'$.verdict' verdict
              FROM vl_run r JOIN vl_job j ON r.job_id=j.id
              WHERE j.scope='FIXED' AND r.reused_id IS NULL AND r.status IN ('DONE','FAILED') AND r.job_id IN (
            """+marks+") ORDER BY j.created,j.id,r.ordinal_no LIMIT 20001",
                (r,n)->new Attempt(r.getString(1),r.getString(2),r.getString(3),r.getString(4),r.getInt(5),
                        r.getString(6),r.getString(7),r.getString(8)),family.toArray());
        if(attempts.size()>20000)return new History(jobs,List.of(),true);
        return new History(jobs,attempts,truncated);
    }
}
