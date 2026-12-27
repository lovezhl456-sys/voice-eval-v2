package cn.voicelab.reports;

import cn.voicelab.common.Json;
import cn.voicelab.reports.BatchSource.*;
import cn.voicelab.reports.Comparisons.Gate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import java.util.*;

/** 列表只取题次键和版本元数据。历史选项只读缓存，V9 则随批次变化。 */
@Component
public class TrendCatalog {
    public record Point(Line line,String title,String system,String target,String scope,String mode,
                        String status,String date,String rule,String route,String sampleKey,String groupKey,
                        int count,String plan,String run,int reportNo,Line basis,Line anchor,
                        boolean baseline,boolean partial,Gate gate,int revision,String planName,String parent) {}
    private final JdbcTemplate db;
    private final BatchSource source;
    private volatile List<Point> legacy;
    TrendCatalog(JdbcTemplate db,BatchSource source){this.db=db;this.source=source;}

    static String keys(Collection<String> ids){return Json.digest(ids.stream().sorted().toList());}
    private static String group(String key,String mode,String rule,String route,Gate gate){
        return Json.digest(List.of(key,mode,rule,route,gate));
    }
    public List<Point> choices(boolean includeArchive){
        var current=new ArrayList<>(fixed());
        if(!includeArchive)return current;
        if(legacy==null)legacy=archive();
        current.addAll(legacy);
        return current;
    }
    private List<Point> archive(){
        var dates=new HashMap<String,String>();
        db.query("SELECT route,recorded FROM vl_archive WHERE category IN ('分项报告','批次')",
                row->{dates.put(row.getString(1),row.getString(2));});
        var list=new ArrayList<Point>();
        var gate=Comparisons.validated(null);
        for(Object x:source.choices(true)){
            var item=(Map<?,?>)x;
            if(!"V8".equals(item.get("scope")))continue;
            String id=item.get("id").toString();
            var lines=((Map<?,?>)item.get("slots")).keySet().stream().map(s->new Line(id,s.toString())).toList();
            for(var batch:source.loadAll(lines)){
                String key=keys(batch.items().keySet());
                String state=batch.items().values().stream().allMatch(e->"DONE".equals(e.status()))?"COMPLETED":"PARTIAL";
                list.add(new Point(batch.line(),batch.title(),batch.system(),id+"|"+batch.line().slot(),"V8",
                    "ARCHIVE",state,dates.getOrDefault(id,""),batch.rule(),"V8",key,group(key,"ARCHIVE",batch.rule(),"V8",gate),
                    batch.items().size(),"","",0,null,null,false,false,gate,0,"",""));
            }
        }
        return List.copyOf(list);
    }

    private record Meta(String title,String mode,String status,String date,String rule,String route,
                        String plan,String run,int reportNo,Line basis,Line anchor,String selected,Gate gate,int revision,String planName) {}
    private List<Point> fixed(){
        var jobs=new LinkedHashMap<String,Meta>();
        db.query("""
            SELECT j.id,j.title,j.mode,j.status,DATE_FORMAT(j.created,'%Y-%m-%dT%H:%i:%s.%fZ') created,
              j.plan->>'$.rules' rules,j.plan->>'$.routeHash' route,j.basis,j.plan->>'$.basisSlot' basis_slot,
              j.plan->>'$.selection.job' selected,rr.plan_id,rr.id run_id,rr.report_no,
              rr.revision,rr.spec->>'$.settings.name' plan_name,rr.spec->'$.settings.gate' gate,rr.spec->>'$.settings.baseline.job' anchor_job,
              rr.spec->>'$.settings.baseline.slot' anchor_slot
            FROM vl_job j LEFT JOIN vl_reg_task rt ON rt.job_id=j.id LEFT JOIN vl_reg_run rr ON rr.id=rt.run_id
            WHERE j.scope='FIXED' AND j.status IN ('COMPLETED','PARTIAL','INTERRUPTED','FAILED','CANCELLED')
            ORDER BY j.created,j.id
            """,rs->{
            var basis=ref(rs.getString("basis"),rs.getString("basis_slot"));
            var anchor=ref(rs.getString("anchor_job"),rs.getString("anchor_slot"));
            var gate=rs.getString("gate");
            jobs.put(rs.getString("id"),new Meta(rs.getString("title"),rs.getString("mode"),rs.getString("status"),
                 rs.getString("created"),Objects.toString(rs.getString("rules"),"9.0"),Objects.toString(rs.getString("route"),"未知"),
                 Objects.toString(rs.getString("plan_id"),""),Objects.toString(rs.getString("run_id"),""),rs.getInt("report_no"),
                 basis,anchor,Objects.toString(rs.getString("selected"),""),gate==null?Comparisons.validated(null):Json.read(gate,Gate.class),
                 rs.getInt("revision"),Objects.toString(rs.getString("plan_name"),"")));
        });
        if(jobs.isEmpty())return List.of();
        Map<Line,List<String>> items=new HashMap<>();
        Map<Line,String> names=new HashMap<>(),targets=new HashMap<>();
        db.query("""
            SELECT r.job_id,r.slot,r.target_id,t.name,t.revision,s.fingerprint,r.round_no FROM vl_run r
            JOIN vl_job j ON r.job_id=j.id JOIN vl_sample s ON r.sample_id=s.id JOIN vl_target t ON t.id=r.target_id
            WHERE j.scope='FIXED' AND j.status IN ('COMPLETED','PARTIAL','INTERRUPTED','FAILED','CANCELLED')
            """,rs->{
            var line=new Line(rs.getString(1),rs.getString(2));
            items.computeIfAbsent(line,k->new ArrayList<>()).add(rs.getString(6)+"@"+rs.getInt(7));
            names.putIfAbsent(line,rs.getString(4)+" · "+rs.getString(5));
            targets.putIfAbsent(line,rs.getString(3));
        });
        var list=new ArrayList<Point>();
        jobs.forEach((id,m)->{
            for(int k=0;k<5;k++){
                var line=new Line(id,Character.toString(65+k));
                var values=items.get(line);
                if(values==null)continue;
                String key=keys(values);
                boolean local=!m.selected().isEmpty()||m.plan().isEmpty()&&m.basis()!=null&&items.getOrDefault(m.basis(),List.of()).size()>values.size();
                String parent=!m.selected().isEmpty()?m.selected():m.basis()==null?"":m.basis().job();
                list.add(new Point(line,m.title(),names.get(line),targets.get(line),"FIXED",m.mode(),m.status(),m.date(),
                    m.rule(),m.route(),key,group(key,m.mode(),m.rule(),m.route(),m.gate()),values.size(),m.plan(),m.run(),
                    m.reportNo(),m.basis(),m.anchor(),k==0&&m.anchor()!=null,local,m.gate(),m.revision(),m.planName(),parent));
            }
        });
        return list;
    }
    private static Line ref(String job,String slot){
        return job==null||slot==null||job.isBlank()||job.equals("null")?null:new Line(job,slot);
    }
}
