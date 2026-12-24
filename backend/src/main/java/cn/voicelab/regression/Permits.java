package cn.voicelab.regression;

import cn.voicelab.regression.RegressionSpec.Definition;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class Permits {
    public record Consent(int revision,String signature,boolean authorized,long expires,int times,
                          BigDecimal perRun,BigDecimal cap) {}
    private final JdbcTemplate db;
    private final PlanBook book;
    private final boolean allowed;
    Permits(JdbcTemplate db,PlanBook book,@Value("${voice.grants}") boolean allowed){
        this.db=db;this.book=book;this.allowed=allowed;
    }
    boolean allowed(){return allowed;}
    public Map<String,Object> active(String plan){
        return db.queryForList("""
            SELECT id,revision,expires_ms expires,max_runs times,used,per_run perRun,cap,reserved
            FROM vl_reg_grant WHERE plan_id=? AND revoked_ms IS NULL ORDER BY created_ms DESC LIMIT 1
            """,plan).stream().findFirst().orElse(Map.of());
    }
    static boolean currency(BigDecimal amount){
        return amount!=null&&amount.scale()<=6&&amount.signum()>=0;
    }
    @Transactional
    public Map<String,Object> enable(String id,Consent body){
        book.enabled();
        require(allowed,"部署者未启用周期外发授权");
        var plan=book.get(id,true);
        PlanBook.same(plan.revision()==body.revision()&&plan.definition().signature().equals(body.signature()));
        var data=plan.definition();
        require(plan.state().equals("ACTIVE")&&!data.settings().calendar().frequency().equals("MANUAL")&&
                data.canGrant()&&body.authorized(),"仅可对运行中的定时接口计划明确授权，外拨或未知费率须逐批确认");
        require(active(id).isEmpty(),"请先撤销已有授权");
        require(body.expires()>System.currentTimeMillis()&&body.times()>0&&body.times()<=10000,
                "请检查到期时间与授权次数");
        require(currency(body.perRun())&&currency(body.cap())&&body.perRun().compareTo(data.estimate())>=0&&
                body.cap().compareTo(body.perRun())>=0&&body.perRun().compareTo(BigDecimal.valueOf(10000))<=0&&
                body.cap().compareTo(BigDecimal.valueOf(100000000))<=0,"单次或累计预留上限不合法");
        db.update("""
            INSERT INTO vl_reg_grant(id,plan_id,revision,signature,expires_ms,max_runs,per_run,cap,created_ms)
            VALUES(?,?,?,?,?,?,?,?,?)
            """,UUID.randomUUID().toString(),id,plan.revision(),data.signature(),body.expires(),body.times(),
                body.perRun(),body.cap(),System.currentTimeMillis());
        return active(id);
    }
    @Transactional
    public void revoke(String id,String grant){
        book.get(id,true);
        PlanBook.same(db.update("UPDATE vl_reg_grant SET revoked_ms=? WHERE id=? AND plan_id=? AND revoked_ms IS NULL",
                System.currentTimeMillis(),grant,id)==1);
    }

    // 与任务入队使用同一事务。累计额度按已授权的预留总和扣减，不把未上报费用当作零。
    String reserve(String plan,int revision,Definition data,long now){
        if(!allowed||!data.canGrant())return null;
        var current=active(plan);
        if(current.isEmpty())return null;
        var grant=current.get("id").toString();
        var amount=data.estimate();
        int changed=db.update("""
            UPDATE vl_reg_grant SET used=used+1,reserved=reserved+?
             WHERE id=? AND plan_id=? AND revision=? AND signature=? AND expires_ms>? AND revoked_ms IS NULL
             AND used<max_runs AND per_run>=? AND reserved+?<=cap
             """,amount,grant,plan,revision,data.signature(),now,amount,amount);
        return changed==1?grant:null;
    }
}
