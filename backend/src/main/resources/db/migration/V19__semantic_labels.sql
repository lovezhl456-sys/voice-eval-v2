-- 语义机器草稿、用量回执和人工判据分开。重启时不自动重发，旧版本与原题只读。
CREATE TABLE vl_semantic_task (
  source_key CHAR(64) NOT NULL, attempt INT NOT NULL, batch CHAR(32) NOT NULL,
  annotation_id VARCHAR(80) NOT NULL, version INT NOT NULL, position_no INT NOT NULL,
  model_name VARCHAR(80) NOT NULL, processor CHAR(64) NOT NULL, approval CHAR(64) NOT NULL,
  state VARCHAR(16) NOT NULL, draft JSON, nano_usd BIGINT, input_tokens INT,
  output_tokens INT, cached_tokens INT, written_tokens INT,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY(source_key,attempt), INDEX semantic_batch(batch,state), INDEX semantic_work(state),
  INDEX semantic_label(annotation_id,version,position_no)
) ENGINE=InnoDB;

CREATE TABLE vl_semantic_case (
  source_key CHAR(64) NOT NULL, revision INT NOT NULL, annotation_id VARCHAR(80) NOT NULL,
  version INT NOT NULL, position_no INT NOT NULL, sample_id VARCHAR(80) NOT NULL, fingerprint CHAR(64) NOT NULL,
  reviewer VARCHAR(60) NOT NULL, attempt INT, rubric_revision INT, payload JSON NOT NULL, submission CHAR(64) NOT NULL,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY(source_key,revision), UNIQUE KEY semantic_once(source_key,submission),
  INDEX semantic_target(sample_id), INDEX semantic_source(annotation_id,version,position_no),
  FOREIGN KEY(sample_id) REFERENCES vl_sample(id),
  FOREIGN KEY(source_key,attempt) REFERENCES vl_semantic_task(source_key,attempt)
) ENGINE=InnoDB;
