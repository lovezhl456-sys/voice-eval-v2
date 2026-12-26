-- 固定回放提交时的留出组口径。组用途事后调整时，已保存的报告仍按原用途解释。
CREATE TABLE vl_job_cohort (
  job_id CHAR(36) PRIMARY KEY,
  evidence JSON NOT NULL,
  FOREIGN KEY(job_id) REFERENCES vl_job(id)
) ENGINE=InnoDB;
