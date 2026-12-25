package cn.voicelab.labeling.quality;

import cn.voicelab.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.labeling.quality.ReviewRules.*;
import static cn.voicelab.labeling.quality.ReviewCatalog.*;

@Repository
class Evidence {
    record Policy(String id,String key,Scope scope,int risk,int rate,int epoch,String state,String notice){}
    record Gauge(int sampled,int passed,int failed,int pending,int stale,int required,Double upper95,boolean ready){}
    private final JdbcTemplate db;
    Evidence(JdbcTemplate db){this.db=db;}
    List<Policy> policies(String id,boolean lock){
        var rows=db.query("""
          SELECT id,scope_key,config,risk_pct,sample_pct,epoch,state,notice FROM vl_label_policy
          WHERE (?='' OR id=?) ORDER BY created DESC,id
          """+(lock?" FOR UPDATE":""),(r,i)->new Policy(r.getString(1),r.getString(2),Json.read(r.getString(3),Scope.class),
                r.getInt(4),r.getInt(5),r.getInt(6),r.getString(7),r.getString(8)),id,id);
        require(id.isEmpty()||!rows.isEmpty(),"未找到试算策略");
        return rows;
    }
    private Set<String> usedFamilies(String id){
        return new HashSet<>(db.queryForList("""
            SELECT DISTINCT i.family_key FROM vl_check_item i JOIN vl_check_round r ON r.id=i.round_id
            WHERE r.policy_id=?
            """,String.class,id));
    }
    static String identity(Window w){return w.id()+"/"+w.version()+"/"+w.index();}
    List<Window> available(Policy policy,Pool pool){
        if(pool==null)return List.of();
        var spent=usedFamilies(policy.id());
        var prior=db.queryForList("""
          SELECT DISTINCT i.annotation_id FROM vl_check_item i JOIN vl_check_round r ON i.round_id=r.id
          WHERE r.kind='CALIBRATION' AND r.subject=?
          """,String.class,policy.scope().field());
        Set<String> previous=new HashSet<>(prior);
        for(var w:pool.holdout())if(previous.contains(w.id()))spent.add(w.family());
        return pool.holdout().stream().filter(w->!spent.contains(w.family())).toList();
    }
    Gauge gauge(Policy policy,Pool pool){
        var rows=db.queryForList("""
           SELECT i.task,i.state,COALESCE(i.matches_reference,0) matched
           FROM vl_check_item i JOIN vl_check_round r ON r.id=i.round_id
           WHERE r.policy_id=? AND r.kind='CALIBRATION' AND r.epoch=?
           """,policy.id(),policy.epoch());
        var valid=new HashMap<String,String>();
        if(pool!=null)for(var w:pool.holdout())valid.put(identity(w),w.family());
        Set<String> seen=new HashSet<>();
        int ok=0,failed=0,pending=0,stale=0;
        for(var row:rows){
            Window w=Json.read((String)row.get("task"),Window.class);
            if(!w.family().equals(valid.get(identity(w)))||!seen.add(w.family())){stale++;continue;}
            String state=row.get("state").toString();
            if(state.equals("OPEN")||state.equals("CONFLICT"))pending++;
            else if("1".equals(row.get("matched").toString())||Boolean.TRUE.equals(row.get("matched")))ok++;
            else failed++;
        }
        int need=minimum(policy.risk());
        boolean usable=failed==0&&stale==0&&pending==0;
        return new Gauge(rows.size(),ok,failed,pending,stale,need,
                usable&&ok>0?upper(ok):null,usable&&ok>=need&&upper(ok)<=policy.risk()/100.0);
    }
    List<Window> live(Policy p,Pool pool,String annotation){
        if(pool==null)return List.of();
        // 同源留出、已处理片段和人工抽审的对象都不能再作为机器放行对象。
        var holds=new HashSet<String>(db.queryForList("""
          SELECT DISTINCT i.family_key FROM vl_check_item i JOIN vl_check_round r ON i.round_id=r.id
          WHERE r.kind='CALIBRATION'
          """,String.class));
        var prior=new HashSet<>(db.queryForList("""
           SELECT CONCAT(annotation_id,'/',version,'/',position_no) FROM vl_label_pick WHERE policy_id=?
           UNION SELECT CONCAT(i.annotation_id,'/',i.version,'/',i.position_no) FROM vl_check_item i
            JOIN vl_check_round r ON r.id=i.round_id WHERE r.kind='MANUAL'
           """,String.class,p.id()));
        return pool.live().stream().filter(w->annotation==null||annotation.equals(w.id()))
                .filter(w->!holds.contains(w.family())&&!prior.contains(identity(w))).limit(200).toList();
    }
    List<Map<String,Object>> effective(Policy p,String doc){
        return db.queryForList("""
          SELECT k.annotation_id annotation,k.version,k.position_no AS itemIndex,k.prediction,k.check_item AS checkItem
          FROM vl_label_pick k LEFT JOIN vl_check_item v ON k.check_item=v.id
          WHERE k.policy_id=? AND k.epoch=? AND (?='' OR k.annotation_id=?)
            AND (k.check_item IS NULL OR (v.state IN ('AGREED','DECIDED') AND v.matches_reference=1))
            AND NOT EXISTS(SELECT 1 FROM vl_annotation a WHERE a.id=k.annotation_id AND a.version>k.version)
            AND NOT EXISTS(SELECT 1 FROM vl_check_item i JOIN vl_check_round r ON r.id=i.round_id
              WHERE r.kind='MANUAL' AND i.annotation_id=k.annotation_id AND i.version=k.version AND i.position_no=k.position_no)
          """,p.id(),p.epoch(),doc,doc);
    }
    List<Map<String,Object>> entries(Policy p){
        return db.queryForList("""
            SELECT r.id,r.kind,r.epoch,r.created,COUNT(*) total,SUM(i.state='OPEN') pending,
             SUM(i.state='CONFLICT') disputes,SUM(i.matches_reference=0) errors
            FROM vl_check_round r JOIN vl_check_item i ON r.id=i.round_id
            WHERE r.policy_id=? GROUP BY r.id ORDER BY r.created DESC,r.id
            """,p.id());
    }
    List<Map<String,Object>> log(Policy p){
        return db.queryForList("""
            SELECT state,operator_name AS operatorName,note,created FROM vl_policy_history
            WHERE policy_id=? ORDER BY id DESC
            """,p.id());
    }
}
