-- 计划、触发与执行分开。时间点为 UTC 毫秒，重复规则另存当地时区。
CREATE TABLE vl_reg_plan (
 id CHAR(36) PRIMARY KEY, name VARCHAR(120) NOT NULL, state VARCHAR(16) NOT NULL,
 revision INT NOT NULL, next_due BIGINT, created_ms BIGINT NOT NULL, updated_ms BIGINT NOT NULL,
 INDEX due(state,next_due)
) ENGINE=InnoDB;

CREATE TABLE vl_reg_version (
 plan_id CHAR(36) NOT NULL, revision INT NOT NULL, definition JSON NOT NULL, created_ms BIGINT NOT NULL,
 PRIMARY KEY(plan_id,revision), FOREIGN KEY(plan_id) REFERENCES vl_reg_plan(id)
) ENGINE=InnoDB;

CREATE TABLE vl_reg_grant (
 id CHAR(36) PRIMARY KEY, plan_id CHAR(36) NOT NULL, revision INT NOT NULL, signature CHAR(64) NOT NULL,
 expires_ms BIGINT NOT NULL, max_runs INT NOT NULL, used INT NOT NULL DEFAULT 0,
 per_run DECIMAL(14,6) NOT NULL, cap DECIMAL(16,6) NOT NULL, reserved DECIMAL(16,6) NOT NULL DEFAULT 0,
 created_ms BIGINT NOT NULL, revoked_ms BIGINT,
 FOREIGN KEY(plan_id,revision) REFERENCES vl_reg_version(plan_id,revision),
 INDEX current_permit(plan_id,revision,revoked_ms),
 CHECK(used<=max_runs AND reserved<=cap)
) ENGINE=InnoDB;

CREATE TABLE vl_reg_run (
 id CHAR(36) PRIMARY KEY, plan_id CHAR(36) NOT NULL, revision INT NOT NULL, event_key VARCHAR(120) NOT NULL,
 origin VARCHAR(12) NOT NULL, created_ms BIGINT NOT NULL, due_ms BIGINT, status VARCHAR(24) NOT NULL,
 notice VARCHAR(400) NOT NULL DEFAULT '', spec JSON NOT NULL, grant_id CHAR(36), confirmed_ms BIGINT,
 report_no INT NOT NULL DEFAULT 0, outcome VARCHAR(40) NOT NULL DEFAULT '', blocked_ms BIGINT,
 UNIQUE(plan_id,event_key), FOREIGN KEY(plan_id,revision) REFERENCES vl_reg_version(plan_id,revision),
 FOREIGN KEY(grant_id) REFERENCES vl_reg_grant(id), INDEX activity(status,created_ms), INDEX history(plan_id,created_ms)
) ENGINE=InnoDB;

CREATE TABLE vl_reg_task (
 job_id CHAR(36) PRIMARY KEY, run_id CHAR(36) NOT NULL, seq INT NOT NULL,
 FOREIGN KEY(job_id) REFERENCES vl_job(id), FOREIGN KEY(run_id) REFERENCES vl_reg_run(id), UNIQUE(run_id,seq)
) ENGINE=InnoDB;

CREATE TABLE vl_reg_report (
 run_id CHAR(36) NOT NULL, version INT NOT NULL, created_ms BIGINT NOT NULL,
 digest CHAR(64) NOT NULL, result JSON NOT NULL,
 PRIMARY KEY(run_id,version), FOREIGN KEY(run_id) REFERENCES vl_reg_run(id)
) ENGINE=InnoDB;
