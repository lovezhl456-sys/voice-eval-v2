-- 输入和输出按内容去重。题目、目标是不可变版本，批次始终指向创建时的版本。
CREATE TABLE vl_audio (
  id CHAR(64) PRIMARY KEY, wav LONGBLOB NOT NULL, duration_ms INT NOT NULL,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
CREATE TABLE vl_sample (
  id VARCHAR(80) PRIMARY KEY, title VARCHAR(180) NOT NULL, mode VARCHAR(22) NOT NULL,
  fingerprint CHAR(64) NOT NULL UNIQUE, spec JSON NOT NULL, source VARCHAR(16) NOT NULL,
  original_no INT UNIQUE, created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX sample_time(source,created)
) ENGINE=InnoDB;
CREATE TABLE vl_target (
  id VARCHAR(64) PRIMARY KEY, name VARCHAR(100) NOT NULL, revision VARCHAR(60) NOT NULL,
  kind VARCHAR(28) NOT NULL, config JSON NOT NULL, enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), UNIQUE KEY target_rev(name,revision)
) ENGINE=InnoDB;
CREATE TABLE vl_job (
  id CHAR(36) PRIMARY KEY, request_id VARCHAR(80) NOT NULL UNIQUE,
  title VARCHAR(160) NOT NULL, mode VARCHAR(20) NOT NULL, scope VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL, plan JSON NOT NULL, basis CHAR(36), total INT NOT NULL,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), started TIMESTAMP(3) NULL,
  ended TIMESTAMP(3) NULL, notice VARCHAR(240) NOT NULL DEFAULT '',
  INDEX queue(status,created), INDEX job_time(scope,created)
) ENGINE=InnoDB;
CREATE TABLE vl_run (
  id CHAR(36) PRIMARY KEY, job_id CHAR(36) NOT NULL, ordinal_no INT NOT NULL,
  sample_id VARCHAR(80) NOT NULL, slot CHAR(1) NOT NULL, target_id VARCHAR(64) NOT NULL,
  round_no INT NOT NULL, status VARCHAR(20) NOT NULL, result JSON NULL,
  caller CHAR(64), assistant CHAR(64), mixed CHAR(64),
  FOREIGN KEY (job_id) REFERENCES vl_job(id),
  FOREIGN KEY (sample_id) REFERENCES vl_sample(id),
  FOREIGN KEY (caller) REFERENCES vl_audio(id),
  FOREIGN KEY (assistant) REFERENCES vl_audio(id),
  FOREIGN KEY (mixed) REFERENCES vl_audio(id),
  UNIQUE KEY pairing(job_id,sample_id,round_no,slot), UNIQUE KEY plan_slot(job_id,ordinal_no)
) ENGINE=InnoDB;
CREATE TABLE vl_review (
  id BIGINT AUTO_INCREMENT PRIMARY KEY, run_id CHAR(36) NOT NULL, verdict VARCHAR(20) NOT NULL,
  note VARCHAR(600) NOT NULL, created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (run_id) REFERENCES vl_run(id), INDEX latest(run_id,id)
) ENGINE=InnoDB;
CREATE TABLE vl_suite (
  id CHAR(36) PRIMARY KEY, name VARCHAR(120) NOT NULL, source_job CHAR(36),
  samples JSON NOT NULL, created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
) ENGINE=InnoDB;
CREATE TABLE vl_archive (
  route VARCHAR(250) PRIMARY KEY, title VARCHAR(240) NOT NULL, category VARCHAR(40) NOT NULL,
  payload LONGTEXT NOT NULL, recorded VARCHAR(40) NOT NULL
) ENGINE=InnoDB;
CREATE TABLE vl_import (
  fingerprint CHAR(64) PRIMARY KEY, created TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
