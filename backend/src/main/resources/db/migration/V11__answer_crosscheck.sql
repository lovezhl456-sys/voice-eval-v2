-- 同一通可分别核对两种识别器。保留已经确认的首路摘要，不把第二路当作另一通或另一名复核人。
ALTER TABLE vl_answer_task ADD COLUMN asr_model VARCHAR(16) NOT NULL DEFAULT 'qwen';
ALTER TABLE vl_answer_review ADD COLUMN other_task_id CHAR(64) NULL,
  ADD FOREIGN KEY(other_task_id) REFERENCES vl_answer_task(id);
