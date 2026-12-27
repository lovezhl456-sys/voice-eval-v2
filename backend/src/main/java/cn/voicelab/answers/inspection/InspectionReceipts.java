package cn.voicelab.answers.inspection;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

/** 同一复核任务可重试。每个版本只有一次交付权，旧回执只能回填原请求。 */
@Component
final class InspectionReceipts {
    private final JdbcTemplate db;
    InspectionReceipts(JdbcTemplate db){this.db=db;}

    record Receipt(int attempt,String approval,String state,Long nanoUsd,Integer inputTokens,Integer outputTokens,
                   Integer cachedTokens,Integer writtenTokens,String moment){}

    void approve(String id,int version,String signature){
        db.update("""
            INSERT INTO vl_inspect_receipt(task_id,attempt,approval,state)
              VALUES(?,?,?,'APPROVED') ON DUPLICATE KEY UPDATE task_id=task_id
            """,id,version,signature);
    }

    void begin(String id,int version){
        int n=db.update("""
            UPDATE vl_inspect_receipt SET state='DISPATCHED'
             WHERE task_id=? AND attempt=? AND state='APPROVED'
            """,id,version);
        require(n==1,"本次批准记录缺失或已经处理，请重新预览");
    }

    void close(String id,int version){
        db.update("""
            UPDATE vl_inspect_receipt SET state=IF(state='APPROVED','UNSENT','UNKNOWN')
              WHERE task_id=? AND attempt=? AND state IN ('APPROVED','DISPATCHED')
            """,id,version);
    }
    void settle(String id,int version,InspectionEngine.Model result){
        var e=result.evidence();
        int n=db.update("""
            UPDATE vl_inspect_receipt SET state=?,nano_usd=?,input_tokens=?,output_tokens=?,cached_tokens=?,written_tokens=?
              WHERE task_id=? AND attempt=? AND state IN ('DISPATCHED','UNKNOWN')
            """,e.guarded()?"UNSENT":"METERED",result.nanoUsd(),e.inputTokens(),e.outputTokens(),
                e.cachedTokens(),e.writtenTokens(),id,version);
        require(n==1,"无法核对复核回执");
    }
    void recover(){
        db.update("""
            UPDATE vl_inspect_receipt r JOIN vl_inspect_task t ON r.task_id=t.id
              SET r.state=IF(r.state='APPROVED','UNSENT','UNKNOWN')
              WHERE r.state IN ('APPROVED','DISPATCHED') AND t.state='INTERRUPTED' AND t.version=r.attempt+1
            """);
    }
    Map<String,List<Receipt>> read(Collection<String> ids){
        if(ids.isEmpty())return Map.of();
        var grouped=new LinkedHashMap<String,List<Receipt>>();
        db.query("""
            SELECT task_id,attempt,approval,state,nano_usd,input_tokens,output_tokens,cached_tokens,written_tokens,
              DATE_FORMAT(updated,'%Y-%m-%dT%H:%i:%sZ')
            FROM vl_inspect_receipt WHERE task_id IN (
            """+InspectionSource.params(ids.size())+") ORDER BY task_id,attempt DESC",rs->{
                var receipt=new Receipt(rs.getInt(2),rs.getString(3),rs.getString(4),rs.getObject(5,Long.class),
                        rs.getObject(6,Integer.class),rs.getObject(7,Integer.class),rs.getObject(8,Integer.class),
                        rs.getObject(9,Integer.class),rs.getString(10));
                grouped.computeIfAbsent(rs.getString(1),k->new ArrayList<>()).add(receipt);
            },ids.toArray());
        return grouped;
    }
}
