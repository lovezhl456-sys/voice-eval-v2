package cn.voicelab.jobs;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

/** 与领取通话共用事务和当前读。撤销与领取串行，已进入媒体处理的通话不被静默重拨。 */
@Component
final class RunPermission {
    private final JdbcTemplate db;
    private final boolean enabled,grants;
    RunPermission(JdbcTemplate db,@Value("${voice.regression}") boolean enabled,@Value("${voice.grants}") boolean grants){
        this.db=db;this.enabled=enabled;this.grants=grants;
    }
    void check(String job){
        db.query("""
            SELECT r.status,r.blocked_ms,r.grant_id,r.confirmed_ms,g.expires_ms,g.revoked_ms,
              (g.plan_id=r.plan_id AND g.revision=r.revision AND g.signature=r.spec->>'$.signature') bound
            FROM vl_reg_task t JOIN vl_reg_run r ON r.id=t.run_id
            LEFT JOIN vl_reg_grant g ON g.id=r.grant_id WHERE t.job_id=? FOR SHARE
            """,rs->{
                require(enabled&&rs.getString("status").equals("RUNNING")&&rs.getObject("blocked_ms")==null&&
                        rs.getObject("confirmed_ms")!=null,"回归运行已停用，未继续发送");
                if(rs.getString("grant_id")!=null)require(grants&&rs.getBoolean("bound")&&
                        rs.getObject("revoked_ms")==null&&rs.getLong("expires_ms")>System.currentTimeMillis(),
                        "周期外发授权已撤销或过期，未继续发送");
            },job);
    }
}
