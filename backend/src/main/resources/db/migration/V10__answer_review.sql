-- 回答核对另存。原判、评测复听、标注版本和发布记录均不改写。
CREATE TABLE vl_answer_task (
  seq BIGINT AUTO_INCREMENT PRIMARY KEY, id CHAR(64) NOT NULL UNIQUE,
  run_id CHAR(36) NOT NULL, evidence CHAR(64) NOT NULL, asr CHAR(64) NOT NULL, judge_hash VARCHAR(64) NOT NULL,
  state VARCHAR(16) NOT NULL, version INT NOT NULL DEFAULT 1, notice VARCHAR(240) NOT NULL DEFAULT '',
  result JSON NULL, created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  FOREIGN KEY(run_id) REFERENCES vl_run(id), INDEX answer_queue(state,seq), INDEX answer_history(run_id,seq)
) ENGINE=InnoDB;

-- 只复用原声、角色、语种、识别器与识别方式完全相同的整段转写。
CREATE TABLE vl_answer_text (
  id CHAR(64) PRIMARY KEY, track CHAR(64) NOT NULL, asr CHAR(64) NOT NULL, lane VARCHAR(16) NOT NULL,
  lang VARCHAR(16) NOT NULL, transcript TEXT NOT NULL, millis INT NOT NULL, load_ms INT NOT NULL,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), FOREIGN KEY(track) REFERENCES vl_audio(id)
) ENGINE=InnoDB;

CREATE TABLE vl_answer_review (
  run_id CHAR(36) NOT NULL, version INT NOT NULL, evidence CHAR(64) NOT NULL, task_id CHAR(64) NULL,
  decision VARCHAR(20) NOT NULL, reviewer VARCHAR(80) NOT NULL, note VARCHAR(800) NOT NULL,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3), PRIMARY KEY(run_id,version),
  FOREIGN KEY(run_id) REFERENCES vl_run(id), FOREIGN KEY(task_id) REFERENCES vl_answer_task(id)
) ENGINE=InnoDB;
