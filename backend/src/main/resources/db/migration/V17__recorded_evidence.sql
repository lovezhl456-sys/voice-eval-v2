-- 原判、音频、标注和人工听评一律不回写。每份证据绑定原始投递，不以任务别名复制。
CREATE TABLE vl_inspect_task (
  seq BIGINT AUTO_INCREMENT PRIMARY KEY, id CHAR(64) NOT NULL UNIQUE, run_id CHAR(36) NOT NULL,
  evidence CHAR(64) NOT NULL, step VARCHAR(8) NOT NULL, turn_no INT NOT NULL, source_id CHAR(64) NOT NULL,
  reader_hash CHAR(64) NOT NULL, judge_hash VARCHAR(64) NOT NULL, state VARCHAR(16) NOT NULL,
  version INT NOT NULL DEFAULT 1, notice VARCHAR(220) NOT NULL DEFAULT '', result JSON NULL,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX inspect_queue(state,seq), INDEX inspect_source(run_id,evidence,seq),
  FOREIGN KEY(run_id) REFERENCES vl_run(id)
) ENGINE=InnoDB;

-- 复听修订只用于分析、抽检及对照，不产生逐轮盲评票。此前的记录和机器意见均可回读。
CREATE TABLE vl_inspect_review (
  run_id CHAR(36) NOT NULL, turn_no INT NOT NULL, revision INT NOT NULL, evidence CHAR(64) NOT NULL,
  source_id CHAR(64) NOT NULL, judge_id VARCHAR(64) NOT NULL, payload JSON NOT NULL,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (run_id,turn_no,revision), FOREIGN KEY(run_id) REFERENCES vl_run(id),
  INDEX inspect_review_time(created)
) ENGINE=InnoDB;

-- 同题要求由人工在工作台定义，版本只供复核。不会送给被测或评审模型。
CREATE TABLE vl_inspect_rubric (
  sample_id VARCHAR(80) NOT NULL, turn_no INT NOT NULL, revision INT NOT NULL, fingerprint CHAR(64) NOT NULL,
  payload JSON NOT NULL, created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY(sample_id,turn_no,revision), FOREIGN KEY(sample_id) REFERENCES vl_sample(id)
) ENGINE=InnoDB;
