package cn.voicelab.lab.trials;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import com.fasterxml.jackson.databind.JsonNode;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

/** 专项只保存服务端已经验证的输入和计算结果，不创建正式任务，也不重放历史提交。 */
@Service
public class TrialStore {
    private static final Set<String> KINDS = Set.of("fulfillment", "perturbation");
    private static final int PAGE_SIZE = 20;
    private final JdbcTemplate db;

    public TrialStore(JdbcTemplate db) {
        this.db = db;
    }

    public record Entry(String id, String kind, String title, String created) {}
    public record Page(List<Entry> entries, boolean more) {}
    public record Detail(String id, String kind, String title, String created, JsonNode input, JsonNode result) {}

    private static String category(String kind) {
        require(kind != null && KINDS.contains(kind), "请选择业务履约或同源干扰试验");
        return "trial_" + kind;
    }

    // 同一个请求在重试或并发时落到同一行。签名另含输入和结果，避免复用请求号覆盖旧记录。
    static String trialId(String requestId) {
        require(requestId != null && requestId.matches("[a-zA-Z0-9_-]{12,80}"), "无效的试验保存编号");
        return Json.digest(List.of("voice-trial-v1", requestId)).substring(0, 36);
    }

    @Transactional
    public String save(String kind, String requestId, String title, Object input, Object result) {
        String type = category(kind);
        String id = trialId(requestId);
        require(input != null && result != null, "缺少完整试验结果，请重新运行");
        String signature = Json.digest(List.of(type, input, result));
        String body = Json.write(Map.of("signature", signature, "input", input, "result", result));
        require(body.getBytes(StandardCharsets.UTF_8).length <= 2_097_152, "结果过大，请减少试验样本");
        db.update("""
                INSERT INTO vl_snapshot(id,kind,title,payload) VALUES(?,?,?,?)
                ON DUPLICATE KEY UPDATE id=id
                """, id, type, Problem.label(title, 160, "试验名称"), body);
        String stored = db.queryForObject("""
                SELECT payload->>'$.signature' FROM vl_snapshot WHERE id=? FOR UPDATE
                """, String.class, id);
        if (!signature.equals(stored)) throw new Problem(409, "该保存编号已用于另一份结果，请重新核对");
        return id;
    }

    public Page history(String kind, int page) {
        require(page >= 0 && page <= 100_000, "试验记录页码无效");
        var rows = db.query("""
                SELECT id,title,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%s.%fZ') created_at
                FROM vl_snapshot WHERE kind=? ORDER BY created DESC,id DESC LIMIT ? OFFSET ?
                """, (rs, n) -> new Entry(rs.getString(1), kind, rs.getString(2), rs.getString(3)),
                category(kind), PAGE_SIZE + 1, page * PAGE_SIZE);
        return new Page(rows.stream().limit(PAGE_SIZE).toList(), rows.size() > PAGE_SIZE);
    }

    public Detail get(String kind, String id) {
        require(id != null && id.matches("[a-f0-9]{36}"), "试验记录编号无效");
        var rows = db.query("""
                SELECT title,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%s.%fZ') created_at,payload
                FROM vl_snapshot WHERE kind=? AND id=?
                """, (rs, n) -> {
            JsonNode data = Json.parse(rs.getString("payload"));
            return new Detail(id, kind, rs.getString("title"), rs.getString("created_at"),
                    data.path("input"), data.path("result"));
        }, category(kind), id);
        if (rows.isEmpty()) throw new Problem(404, "当前专项下找不到该试验记录");
        return rows.getFirst();
    }
}
