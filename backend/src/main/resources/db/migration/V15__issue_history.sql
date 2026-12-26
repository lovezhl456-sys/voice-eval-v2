-- 仅用于串行追加关联变更。拆分和合并共用一条事件，原通话、判据和意见均不修改。
CREATE TABLE vl_issue_guard (
  id TINYINT PRIMARY KEY
) ENGINE=InnoDB;
INSERT INTO vl_issue_guard(id) VALUES(1);
CREATE TABLE vl_issue_event (
  seq BIGINT AUTO_INCREMENT PRIMARY KEY,
  request_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  request_hash CHAR(64) NOT NULL,
  run_id CHAR(36) NOT NULL,
  payload JSON NOT NULL,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (run_id) REFERENCES vl_run(id)
) ENGINE=InnoDB;
