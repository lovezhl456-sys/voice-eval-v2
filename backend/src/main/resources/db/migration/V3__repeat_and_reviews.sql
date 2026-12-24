-- 复用的通话引用原执行。对照、意见和验收快照只追加，不改原始评分。
ALTER TABLE vl_run ADD COLUMN reused_id CHAR(36) NULL,
  ADD COLUMN started_at TIMESTAMP(3) NULL, ADD COLUMN finished_at TIMESTAMP(3) NULL,
  ADD INDEX run_target(target_id,status), ADD INDEX reused(reused_id);
ALTER TABLE vl_suite ADD COLUMN paused BOOLEAN NOT NULL DEFAULT FALSE, ADD COLUMN version INT NOT NULL DEFAULT 1;
CREATE TABLE vl_suite_revision(
  id BIGINT AUTO_INCREMENT PRIMARY KEY, suite_id CHAR(36) NOT NULL,
  version INT NOT NULL, samples JSON NOT NULL, paused BOOLEAN NOT NULL,
  created TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3), UNIQUE(suite_id,version)
) ENGINE=InnoDB;
INSERT INTO vl_suite_revision(suite_id,version,samples,paused) SELECT id,version,samples,paused FROM vl_suite;
CREATE TABLE vl_hearing(
  id BIGINT AUTO_INCREMENT PRIMARY KEY, run_id CHAR(36) NOT NULL, turn_no INT NOT NULL,
  reviewer VARCHAR(60) NOT NULL, panel_id VARCHAR(40) NOT NULL, verdict VARCHAR(18) NOT NULL,
  grades JSON NOT NULL, note VARCHAR(800) NOT NULL, severe BOOLEAN NOT NULL,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (run_id) REFERENCES vl_run(id), INDEX hearing_run(run_id,turn_no,reviewer,panel_id,id)
) ENGINE=InnoDB;
CREATE TABLE vl_snapshot(
  id CHAR(36) PRIMARY KEY, kind VARCHAR(32) NOT NULL, title VARCHAR(160) NOT NULL, payload JSON NOT NULL,
  created TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3), INDEX by_kind(kind,created)
) ENGINE=InnoDB;
