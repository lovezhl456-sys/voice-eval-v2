package cn.voicelab.web.media;

import cn.voicelab.common.Problem;
import cn.voicelab.web.Access;
import java.util.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

/** 正式报告只提供既有投递的定位和证据范围。这里从不读取原声、期望、文本、复核意见或目标配置。 */
@RestController
@RequestMapping("/api/media")
public final class OriginalScope {
    private final Access access;
    private final JdbcTemplate db;
    public OriginalScope(Access access,JdbcTemplate db){this.access=access;this.db=db;}
    public record View(String scope,String reason,String job,String slot,int round,int version,boolean reference){}
    @GetMapping("/original/{id}")
    public View read(HttpServletRequest request,@PathVariable String id){
        access.requireAdmin(request);
        Problem.require(id.matches("[a-zA-Z0-9_-]{1,64}"),"请从原报告进入");
        var items=db.query("""
            SELECT r.job_id,r.slot,r.round_no,t.reused_id IS NOT NULL,
              r.mixed IS NOT NULL OR r.assistant IS NOT NULL,r.result->>'$.trace.playout.version',
              EXISTS(SELECT 1 FROM vl_family_member f JOIN vl_holdout h ON h.family=f.family
                 WHERE f.sample_id=r.sample_id AND (h.split_name='HOLDOUT' OR h.used_job IS NOT NULL))
            FROM vl_run t JOIN vl_run r ON r.id=COALESCE(t.reused_id,t.id)
            JOIN vl_job j ON j.id=r.job_id WHERE t.id=? AND j.scope='FIXED'
            """,(r,n)->{
                if(r.getBoolean(7))return new View("NONE","留出组资料不进入工程实验，请返回原报告。",null,null,0,0,false);
                String version=r.getString(6);
                int format="1".equals(version)?1:0;
                boolean playable=r.getBoolean(5);
                String gap=version==null?"未留存队列计量。":format!=1?"没有可兼容的计量版本。":"只有结束摘要，未保存可再生源包和完整操作前缀。";
                return new View(playable?"LISTEN":"NONE",gap+(playable?"可在原时间轴复听，不能据此还原分包或队列。":"没有可复听的原轨。"),
                        r.getString(1),r.getString(2),r.getInt(3),format,r.getBoolean(4));
            },id);
        if(items.isEmpty())throw new Problem(404,"当前来源没有可用工程证据，请返回原入口");
        return items.getFirst();
    }
}
