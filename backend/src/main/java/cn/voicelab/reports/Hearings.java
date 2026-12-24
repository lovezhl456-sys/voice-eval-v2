package cn.voicelab.reports;

import cn.voicelab.common.*;
import cn.voicelab.evaluation.Observation;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class Hearings {
    public record Vote(int turn,String reviewer,String panel,String verdict,Map<String,Integer> grades,
                       String note,boolean severe,long previous) {}
    public record Panel(String name,List<String> runs) {}
    private final JdbcTemplate db;
    private final Snapshots snapshots;
    public Hearings(JdbcTemplate db,Snapshots snapshots){this.db=db;this.snapshots=snapshots;}
    public List<Map<String,Object>> search(String q,String state,String job,int page){
        require(page>=0&&page<=100000 && q.length()<201,"搜索条件无效");
        return db.queryForList("""
          SELECT r.id,r.job_id job,r.slot,r.round_no roundNo,j.title batch,j.scope,j.mode route,s.mode,
          s.title,s.original_no originalNo,r.status,r.result->>'$.verdict' verdict,r.result->>'$.firstMs' firstMs,
          r.mixed,r.reused_id reused,DATE_FORMAT(j.created,'%Y-%m-%dT%H:%i:%sZ') created,
          (SELECT COUNT(*) FROM vl_hearing h WHERE h.run_id=COALESCE(r.reused_id,r.id)) votes,
          COALESCE(CONCAT(t.name,' · ',t.revision),r.target_id) systemName
          FROM vl_run r JOIN vl_job j ON j.id=r.job_id JOIN vl_sample s ON s.id=r.sample_id
          LEFT JOIN vl_target t ON t.id=r.target_id
          WHERE (?='' OR LOCATE(?,CONCAT_WS(' ',s.title,s.original_no,j.title,t.name,t.revision,r.target_id))>0)
          AND (?='' OR r.status=? OR r.result->>'$.verdict'=?)
          AND (?='' OR r.job_id=?) ORDER BY j.created DESC,j.id,r.ordinal_no LIMIT 41 OFFSET ?
          """,q,q,state,state,state,job,job,page*40);
    }
    public Map<String,Object> read(String id,String panel){
        boolean blind=panel!=null&&!panel.isBlank();
        if(blind)checkPanel(panel,id);
        var list=db.queryForList("""
             SELECT r.id,r.reused_id,r.caller,r.assistant,r.mixed,r.result,r.status,s.spec->>'$.expected' expected,s.spec->>'$.rule' ruleInfo,
             s.mode,s.title,r.round_no roundNo,j.title batch,r.slot,r.job_id job,s.id sample
             FROM vl_run r JOIN vl_sample s ON s.id=r.sample_id JOIN vl_job j ON j.id=r.job_id WHERE r.id=?
             """,id);
        if(list.isEmpty())throw new Problem(404,"找不到这通录音");
        var value=list.get(0);
        if(value.get("reused_id")!=null)return read(value.get("reused_id").toString(),panel);
        Observation result=value.get("result")==null?null:Json.read(value.get("result").toString(),Observation.class);
        String rules=Objects.toString(value.remove("ruleInfo"),"");
        if(rules.startsWith("{")&&Json.parse(rules).path("expectations").isArray())
            value.put("expectations",Json.parse(rules).path("expectations"));
        if(blind){
            value.keySet().retainAll(Set.of("id","caller","assistant","mixed","expected","expectations"));
            value.put("turns",result==null?List.of():result.timings());
        }else{
            value.put("result",result);value.put("history",history(id,""));
        }
        return value;
    }

    private List<Map<String,Object>> history(String id,String panel){
        var list=db.queryForList("""
          SELECT id,turn_no turnNo,reviewer,verdict,grades,note,severe,panel_id panel,
          DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%sZ') created FROM vl_hearing
          WHERE run_id=? AND (?='' OR panel_id=?) ORDER BY id DESC
          """,id,panel,panel);
        for(var m:list)m.put("grades",Json.parse(m.get("grades").toString()));
        return list;
    }
    public Map<String,Object> previous(String id,String panel,String reviewer,int turn){
        checkPanel(panel,id);
        return history(id,panel).stream().filter(h->h.get("reviewer").equals(reviewer)
            && ((Number)h.get("turnNo")).intValue()==turn).findFirst().orElse(Map.of());
    }

    @Transactional
    public Object vote(String id,Vote v){
        String reviewer=Problem.label(v.reviewer(),60,"听评人");
        String panel=Objects.toString(v.panel(),"");
        if(!panel.isBlank())checkPanel(panel,id);
        var rows=db.queryForList("SELECT result FROM vl_run WHERE id=? AND mixed IS NOT NULL AND reused_id IS NULL FOR UPDATE",String.class,id);
        require(!rows.isEmpty(),"请选择有原始音轨的通话");
        var obs=Json.read(rows.get(0),Observation.class);
        require(v.turn()>=1 && v.turn()<=Math.max(1,obs.timings().size()),"无此话轮");
        require(v.grades()!=null && v.grades().entrySet().stream().allMatch(e->
            Set.of("natural","timing","tone","clear").contains(e.getKey())&&e.getValue()!=null&&e.getValue()>=1&&e.getValue()<=5),"听感分数应为 1 至 5");
        require(v.note()!=null&&v.note().length()<=800&&Set.of("PASS","FAIL","UNKNOWN").contains(v.verdict()),"请检查结论与备注");
        require(!v.severe()||v.verdict().equals("FAIL"),"严重错误需选择不通过");
        if(reviewer.equals("裁决")&&!panel.isBlank())require(disputed(history(id,panel),v.turn()),"没有需要裁决的分歧");
        Long previous=db.queryForObject("""
            SELECT COALESCE(MAX(id),0) FROM vl_hearing WHERE run_id=? AND turn_no=? AND reviewer=? AND panel_id=?
            """,Long.class,id,v.turn(),reviewer,panel);
        if(previous==null||v.previous()!=previous)throw new Problem(409,"该话轮的意见已更新，请刷新后核对");
        db.update("""
            INSERT INTO vl_hearing(run_id,turn_no,reviewer,panel_id,verdict,grades,note,severe)
            VALUES(?,?,?,?,?,?,?,?)
            """,id,v.turn(),reviewer,panel,v.verdict(),Json.write(v.grades()),v.note(),v.severe());
        return Map.of("saved",true);
    }

    public String panel(Panel p){
        require(p.runs()!=null && !p.runs().isEmpty() && p.runs().size()<=100,"请选择 1 至 100 通");
        var runs=new LinkedHashSet<String>();
        String scope=null;
        for(String id:p.runs()){
            var rows=db.queryForList("""
              SELECT COALESCE(r.reused_id,r.id) id,j.scope FROM vl_run r JOIN vl_job j ON j.id=r.job_id
              WHERE r.id=? AND r.status='DONE' AND r.mixed IS NOT NULL AND r.caller IS NOT NULL AND r.assistant IS NOT NULL
              """,id);
            require(rows.size()==1,"只有执行完成且三轨齐全的通话可以进入盲评");
            var item=rows.get(0);
            if(scope==null)scope=item.get("scope").toString();
            require(scope.equals(item.get("scope")),"不同来源请分组校准");
            runs.add(item.get("id").toString());
        }
        var order=new ArrayList<>(runs);
        Collections.shuffle(order);
        return snapshots.save("blind",p.name(),Map.of("runs",order,"scope",scope));
    }
    private void checkPanel(String panel,String id){
        for(var item:snapshots.get("blind",panel).path("runs"))if(item.asText().equals(id))return;
        throw new Problem("通话不在本次盲评中");
    }
    private static boolean disputed(List<Map<String,Object>> history,int turn){
        Set<String> voters=new HashSet<>(),labels=new HashSet<>();
        for(var h:history){
            if(((Number)h.get("turnNo")).intValue()!=turn)continue;
            String person=h.get("reviewer").toString();
            if(!voters.add(person))continue;
            if(person.equals("裁决"))return !labels.isEmpty() && labels.size()>1;
            labels.add(h.get("verdict").toString());
        }
        return labels.size()>1;
    }
    public Object panelStats(String id){
        var rows=new ArrayList<Object>();
        int agreed=0,total=0,aligned=0,known=0;
        for(var item:snapshots.get("blind",id).path("runs")){
            String run=item.asText();
            var all=history(run,id);
            var obs=Json.read(db.queryForObject("SELECT result FROM vl_run WHERE id=?",String.class,run),Observation.class);
            for(int turn=1;turn<=Math.max(1,obs.timings().size());turn++){
                var latest=new LinkedHashMap<String,String>();
                for(var v:all)if(((Number)v.get("turnNo")).intValue()==turn)
                    latest.putIfAbsent(v.get("reviewer").toString(),v.get("verdict").toString());
                String decision=latest.remove("裁决");
                boolean conflict=disputed(all,turn);
                if(latest.size()>=2){total++;if(new HashSet<>(latest.values()).size()==1)agreed++;}
                String conclusion=conflict?"分歧":decision!=null?decision:latest.size()<2?"待评":latest.values().iterator().next();
                if(obs.matched()!=null&&turn==obs.timings().size()&&Set.of("PASS","FAIL").contains(conclusion)){
                    known++;if(obs.matched()==conclusion.equals("PASS"))aligned++;
                }
                rows.add(Map.of("run",run,"turn",turn,"votes",latest.size(),"decision",conclusion));
            }
        }
        return Map.of("rows",rows,"agreed",agreed,"total",total,"aligned",aligned,"known",known);
    }
}
