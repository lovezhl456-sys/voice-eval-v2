CREATE TABLE vl_authorization (
  job_id CHAR(36) PRIMARY KEY, budget DECIMAL(12,6) NOT NULL, reserved DECIMAL(12,6) NOT NULL,
  signature CHAR(64) NOT NULL, disclosure JSON NOT NULL,
  confirmed_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  FOREIGN KEY (job_id) REFERENCES vl_job(id),
  CHECK (budget >= reserved AND reserved >= 0)
) ENGINE=InnoDB;
