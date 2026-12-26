package cn.voicelab.lab.fulfillment;

import cn.voicelab.common.Problem;
import java.util.List;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static cn.voicelab.lab.fulfillment.Fulfillment.*;

/** 只读既有双 AI 对练。原账本由文字包含关系生成，没有结构化工具回执或逐句实播证明。 */
@Component
final class LabEvidence {
    private final JdbcTemplate db;
    LabEvidence(JdbcTemplate db){this.db=db;}

    // lab/scenarios.js v3 中 customer、assistant、target 的 UTF-8 原文以 U+001F 分隔。
    // 旧计划没有保存模板号。三项都匹配才标明来源，不按任务名或关键词推测。
    private static final String METADATA="""
        SELECT j.id,j.status,DATE_FORMAT(j.created,'%Y-%m-%dT%H:%i:%s.%fZ') created_at,
          CASE SHA2(CONCAT(j.plan->>'$.input.goal',CHAR(31),j.plan->>'$.input.instruction',
                           CHAR(31),j.plan->>'$.input.rubric'),256)
            WHEN '722b3cd636a2c87e8c0ad1bc3999e3d47ff5917769bf090f1c34c2259e6773f6' THEN 'CANCEL'
            WHEN 'f350277ddf4efcc5768038bcb20a8986f807386ce83dc39cc7d23a6341dc73ff' THEN 'PROMISE'
            ELSE 'UNKNOWN'
          END scenario
        """;
    List<History> history(){
        return db.query(METADATA+"""
             FROM vl_lab_job j WHERE j.kind='DUPLEX' ORDER BY j.created DESC,j.id DESC LIMIT 80
            """,(rs,n)->new History(rs.getString("id"),rs.getString("scenario"),rs.getString("status"),
                    rs.getString("created_at")));
    }
    Result read(String id){
        var rows=db.query(METADATA+"""
            ,j.result->>'$.duration' duration_ms,JSON_LENGTH(j.result,'$.ledger') matches_count,
             j.result->>'$.assisted' assisted,j.mixed IS NOT NULL AND j.assistant IS NOT NULL has_audio
             FROM vl_lab_job j WHERE j.kind='DUPLEX' AND j.id=?
            """,(r,n)->{
                Integer duration=r.getString("duration_ms")==null?null:r.getInt("duration_ms");
                Integer matches=r.getString("matches_count")==null?null:r.getInt("matches_count");
                Lab evidence=new Lab(r.getString("id"),r.getString("status"),r.getString("created_at"),
                        r.getBoolean("has_audio"),duration,matches,"true".equals(r.getString("assisted")));
                return report(r.getString("scenario"),evidence);
            },id);
        if(rows.isEmpty())throw new Problem(404,"找不到该双 AI 对练记录");
        return rows.getFirst();
    }

    static Result report(String scenario,Lab lab){
        boolean known=!"UNKNOWN".equals(scenario);
        String audio=lab.hasAudio()?"有原录音，但没有可对齐到必告知项的实播证据":"缺少完整原录音，不能确定实际告知";
        List<Check> checks=List.of(
            new Check("SCENE","场景来源",known?PASS:REVIEW,known?"与原对练卡 v3 的三项内容一致":"无法匹配冻结场景，不能按标题推定",List.of()),
            new Check("HISTORY","工具请求",REVIEW,"原文字命中不能证明客户授权、工具调用或写入",List.of()),
            new Check("STATE","最终状态",REVIEW,"原对练没有业务工具适配器、状态差异和幂等回执",List.of()),
            new Check("NOTICE","必须告知",REVIEW,audio,List.of()));
        var findings=checks.stream().filter(c->REVIEW.equals(c.status()))
                .map(c->new Finding(c.code(),REVIEW,c.reason(),0)).toList();
        var metrics=new Metrics(null,null,null,null,null,null,lab.legacyMatches());
        return new Result("LAB",scenario,known?Scenarios.resolve(scenario).version():0,RULE_VERSION,REVIEW,
                "只读原对练。没有结构化工具回执和逐项实播依据，履约待核。",checks,findings,List.of(),List.of(),metrics,lab);
    }
}
