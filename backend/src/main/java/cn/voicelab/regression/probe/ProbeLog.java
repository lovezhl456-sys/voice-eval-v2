package cn.voicelab.regression.probe;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import static cn.voicelab.common.Problem.require;

@Service
public class ProbeLog {
    public record Entry(String id,int revision,long dueMs,long lastDueMs,int slots,String state,String reason,
                        String callId,String result,String delivery,String recording,Long dialMs,String intent,String grantId) {}
    public record Totals(int due,int skipped,int blocked,int known,int connected,int unknown,int active,int mediaEnded,int complete) {}
    public record Log(ProbePlans.Plan plan,Totals totals,List<Entry> entries,int offset,int rows) {}
    private final JdbcTemplate db;
    private final ProbePlans plans;
    public ProbeLog(JdbcTemplate db,ProbePlans plans){this.db=db;this.plans=plans;}
    @Transactional(readOnly=true) public Log read(String id,int offset){
        require(offset>=0,"日志起点无效");
        var p=plans.load(id,false);
        var totals=db.queryForObject("""
            SELECT COALESCE(SUM(t.slot_count),0),SUM(IF(t.state='SKIPPED',t.slot_count,0)),SUM(IF(t.state='BLOCKED',t.slot_count,0)),
            COUNT(c.dial_ms),COUNT(c.connected_ms),SUM(t.state='UNKNOWN'),SUM(t.state IN ('QUEUED','RESERVED','RUNNING','SENDING','ARCHIVING')),
            SUM(c.ended_ms IS NOT NULL AND c.sent>0),SUM(c.delivery='COMPLETE')
            FROM vl_probe_trigger t LEFT JOIN vl_probe_call c ON c.request_id=t.id WHERE t.plan_id=?
            """,(r,n)->new Totals(r.getInt(1),r.getInt(2),r.getInt(3),r.getInt(4),r.getInt(5),r.getInt(6),
                r.getInt(7),r.getInt(8),r.getInt(9)),id);
        var rows=db.query("""
            SELECT t.id,t.revision,t.due_ms,t.last_due_ms,t.slot_count,t.state,t.reason,c.id,c.result,c.delivery,c.recording,
                c.dial_ms,i.state,t.grant_id
            FROM vl_probe_trigger t LEFT JOIN vl_probe_call c ON c.request_id=t.id LEFT JOIN vl_probe_intent i ON t.id=i.request_id
            WHERE t.plan_id=? ORDER BY t.due_ms DESC LIMIT 50 OFFSET ?
            """,(r,n)->new Entry(r.getString(1),r.getInt(2),r.getLong(3),r.getLong(4),r.getInt(5),r.getString(6),r.getString(7),
                r.getString(8),r.getString(9),r.getString(10),r.getString(11),(Long)r.getObject(12),r.getString(13),r.getString(14)),id,offset);
        return new Log(p,totals,rows,offset,db.queryForObject("SELECT COUNT(*) FROM vl_probe_trigger WHERE plan_id=?",Integer.class,id));
    }
}
