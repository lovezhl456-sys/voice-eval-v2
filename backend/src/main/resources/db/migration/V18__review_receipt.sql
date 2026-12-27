-- 每次授权都独立保留。已送往复核处理器而没有回执时按费用未知处理，不能以重试成功抵消。
CREATE TABLE vl_inspect_receipt (
  task_id CHAR(64) NOT NULL, attempt INT NOT NULL, approval CHAR(64) NOT NULL, state VARCHAR(16) NOT NULL,
  nano_usd BIGINT NULL, input_tokens INT NULL, output_tokens INT NULL, cached_tokens INT NULL, written_tokens INT NULL,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY(task_id,attempt), INDEX inspect_billing_state(state),
  FOREIGN KEY(task_id) REFERENCES vl_inspect_task(id)
) ENGINE=InnoDB;
