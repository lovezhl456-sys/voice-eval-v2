package cn.voicelab.jobs.probe;

import org.springframework.jdbc.core.JdbcTemplate;

/** 通话范围上界仍用 seq。此修订跟踪新增、进度、归档和可用性变化。 */
public final class ProbeChanges {
    private ProbeChanges() {}

    static void advance(JdbcTemplate db) {
        db.update("""
            INSERT INTO vl_probe_change(singleton,revision) VALUES(1,1)
            ON DUPLICATE KEY UPDATE revision=revision+1
            """);
    }

    public static long current(JdbcTemplate db) {
        return db.queryForObject("SELECT COALESCE(MAX(revision),0) FROM vl_probe_change",Long.class);
    }
}
