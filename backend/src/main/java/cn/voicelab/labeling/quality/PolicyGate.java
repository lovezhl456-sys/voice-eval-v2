package cn.voicelab.labeling.quality;

import java.util.List;
import static cn.voicelab.common.Problem.require;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public final class PolicyGate {
    private final JdbcTemplate db;
    private final ReviewCatalog catalog;
    PolicyGate(JdbcTemplate db,ReviewCatalog catalog){this.db=db;this.catalog=catalog;}
    public void checkExport(String id){
        var group=catalog.documents().stream().filter(d->d.id().equals(id)).findFirst();
        require(group.isPresent()&&!group.get().shared(),"同一来源还包含非训练材料，请核对同源划分后再导出");
    }
    void change(String policy,String state,String name,String note){
        db.update("UPDATE vl_label_policy SET state=?,operator_name=?,notice=? WHERE id=?",state,name,note,policy);
        db.update("INSERT INTO vl_policy_history(policy_id,state,operator_name,note) VALUES(?,?,?,?)",policy,state,name,note);
    }
    void fail(String policy,String reason){
        if(policy==null)return;
        String state=db.queryForObject("SELECT state FROM vl_label_policy WHERE id=? FOR UPDATE",String.class,policy);
        if(!"STOPPED".equals(state)&&!"BLOCKED".equals(state))change(policy,"BLOCKED","抽检",reason);
    }
    public void superseded(String annotation,int next){
        if(next<=1)return;
        List<String> affected=db.queryForList("""
            SELECT DISTINCT r.policy_id FROM vl_check_item i JOIN vl_check_round r ON i.round_id=r.id
            JOIN vl_label_policy p ON r.policy_id=p.id AND p.epoch=r.epoch
            WHERE i.annotation_id=? AND i.version=? AND p.state IN ('SHADOW','ACTIVE')
             AND (r.kind='CALIBRATION' OR r.kind='SPOT' AND i.state IN ('OPEN','CONFLICT'))
            """,String.class,annotation,next-1);
        for(String policy:affected)fail(policy,"留出样本或待抽检录音有新版本，原证据失效，已恢复人工审核");
    }
    void decision(String item,String policy,String kind,String state,boolean matches){
        if(policy==null||db.queryForObject("""
          SELECT COUNT(*) FROM vl_check_item i JOIN vl_check_round r ON r.id=i.round_id
          JOIN vl_label_policy p ON p.id=r.policy_id AND p.epoch=r.epoch WHERE i.id=?
          """,Integer.class,item)==0)return;
        if("SPOT".equals(kind)&&"CONFLICT".equals(state))fail(policy,"抽检出现分歧，已撤回本组自动采纳并转人工");
        if(!"CONFLICT".equals(state)&&!matches)fail(policy,"发现误采纳或无法确认的样本，本组改为人工审核");
    }
}
