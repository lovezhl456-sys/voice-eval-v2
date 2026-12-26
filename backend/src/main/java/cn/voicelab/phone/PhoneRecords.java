package cn.voicelab.phone;

import cn.voicelab.common.Problem;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public final class PhoneRecords {
    public record Call(String id,String job,String batch,String route,String title,String slot,
                       int roundNo,String status,boolean measured) {}
    private final JdbcTemplate db;
    public PhoneRecords(JdbcTemplate db){this.db=db;}

    // 多取一条只用于判定下一页。沿用副本不重复列出，不把整通追踪、号码或原始信令带入清单。
    public List<Call> page(int page){
        Problem.require(page>=0&&page<=100000,"页码无效");
        return db.query("""
                SELECT r.id,r.job_id,j.title,j.mode,s.title,r.slot,r.round_no,r.status,
                       COALESCE(JSON_LENGTH(r.result,'$.trace.phone'),0)>0
                FROM vl_run r JOIN vl_job j ON j.id=r.job_id JOIN vl_sample s ON s.id=r.sample_id
                WHERE j.mode IN ('PHONE','PCMA','INBOUND') AND r.reused_id IS NULL AND r.result IS NOT NULL
                ORDER BY j.created DESC,j.id,r.ordinal_no LIMIT 21 OFFSET ?
                """,(row,n)->new Call(row.getString(1),row.getString(2),row.getString(3),row.getString(4),
                        row.getString(5),row.getString(6),row.getInt(7),row.getString(8),row.getBoolean(9)),page*20);
    }
}
