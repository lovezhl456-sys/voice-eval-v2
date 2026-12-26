package cn.voicelab.reports;

import cn.voicelab.common.Json;
import cn.voicelab.evaluation.Observation;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowCallbackHandler;

/** 按使用场景选择列，批次、版本和题次均用绑定参数。配对与判分由调用方处理。 */
enum ReportQuery {
    REPORT, ANSWERS, HOME, ENDPOINT, PEER;

    record Key(String sample,int round) {}

    private String resultColumn(){
        return switch(this){
            case REPORT -> "r.result";
            case ANSWERS -> "JSON_REMOVE(r.result,'$.turns','$.heard','$.trace')";
            case HOME -> "JSON_REMOVE(r.result,'$.events','$.turns','$.heard','$.answer','$.error','$.trace')";
            case ENDPOINT,PEER -> "JSON_REMOVE(r.result,'$.heard','$.answer','$.error','$.trace')";
        };
    }

    private String sql(boolean oneRow){
        boolean needsOrigin=this==REPORT||this==HOME;
        String query="""
                SELECT r.id,r.slot,r.sample_id,r.round_no,r.reused_id,r.target_id,r.status,r.caller,r.assistant,r.mixed,
                       %s result,s.title,s.fingerprint,s.mode,s.original_no,
                       %s %s
                FROM vl_run r JOIN vl_sample s ON s.id=r.sample_id
                %s
                %s
                WHERE r.job_id=? AND r.slot IN (?,?)
                """.formatted(resultColumn(),
                needsOrigin?"s.spec,t.kind engine,":"",
                this==REPORT?"v.verdict,v.note":"NULL verdict,NULL note",
                needsOrigin?"LEFT JOIN vl_target t ON t.id=r.target_id":"",
                this==REPORT?"LEFT JOIN vl_review v ON v.id=(SELECT MAX(id) FROM vl_review WHERE run_id=COALESCE(r.reused_id,r.id))":"");
        if(this==ANSWERS)query+=" AND EXISTS(SELECT 1 FROM vl_label_case c WHERE c.sample_id=s.id)";
        if(oneRow)query+=" AND r.sample_id=? AND r.round_no=?";
        return query+" ORDER BY r.ordinal_no";
    }

    void read(JdbcTemplate db,String job,String first,String second,Key only,RowCallbackHandler reader){
        List<Object> args=new ArrayList<>(List.of(job,first,second));
        if(only!=null){
            args.add(only.sample());
            args.add(only.round());
        }
        db.query(sql(only!=null),reader,args.toArray());
    }

    private static final Set<String> REPLY_TRACE=Set.of("realtime.responding","realtime.chunk",
            "realtime.gate.revoked","realtime.gate.wait","realtime.gate.open","realtime.release",
            "realtime.preload","realtime.probe.reused","realtime.setup","realtime.gate.withdrawn","realtime.gate.fallback",
            "realtime.gate.context","realtime.gate.grounded","realtime.gate.clarify","realtime.gate.timeout","realtime.gate.spent",
            "realtime.frames","realtime.frame.peak","realtime.processed","realtime.idle");
    private static final Set<String> WAIT_TRACE=Set.of("label.criterion","label.continuation","label.early","label.uncertain",
            "output.first","realtime.detected","realtime.gate.hold","realtime.gate.continued",
            "realtime.gate.expired","realtime.gate.reheard","realtime.gate.yield");
    // 保留可供复听定位的原始事件。完整时间线、转写和人工作答仍由原报告提供。
    Observation observation(String json){
        if(json==null)return null;
        var all=Json.read(json,Observation.class);
        if(this!=ANSWERS)return all;
        boolean wait=all.events()!=null&&all.events().stream().anyMatch(e->e.type().equals("label.continuation"));
        var trace=all.events()==null?null:all.events().stream().filter(e->REPLY_TRACE.contains(e.type())
                ||(wait&&WAIT_TRACE.contains(e.type()))
                ||("SILENT".equals(all.verdict())&&e.type().startsWith("realtime."))).toList();
        return new Observation(all.verdict(),all.matched(),all.firstMs(),all.stopMs(),all.durationMs(),all.lagMs(),
                null,all.answer(),all.error(),trace==null||trace.isEmpty()?null:trace,null);
    }
}
