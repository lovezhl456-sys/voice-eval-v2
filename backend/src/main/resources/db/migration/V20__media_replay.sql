-- 受控合成实验独立归档，原评测、费用、留出组、听评和正式验收表均不回填。
CREATE TABLE vl_media_revision (
  id CHAR(32) PRIMARY KEY, family CHAR(32) NOT NULL, revision INT NOT NULL,
  kind VARCHAR(12) NOT NULL, title VARCHAR(120) NOT NULL,
  parent_id CHAR(32), origin_id CHAR(32), protocol VARCHAR(10) NOT NULL,
  fingerprint CHAR(64) NOT NULL, signature CHAR(64) NOT NULL, body JSON NOT NULL,
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY media_revision(family,revision), INDEX media_recent(kind,created,id),
  INDEX media_history(parent_id)
) ENGINE=InnoDB;

CREATE TABLE vl_media_job (
  id CHAR(32) PRIMARY KEY, signature CHAR(64) NOT NULL, mode VARCHAR(10) NOT NULL,
  suite_id CHAR(32), prior_id CHAR(32), build JSON NOT NULL, state VARCHAR(16) NOT NULL,
  capacity INT NOT NULL, total INT NOT NULL, note VARCHAR(200) NOT NULL DEFAULT '',
  created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  INDEX media_queue(state,created,id), INDEX media_suite(suite_id,created),
  FOREIGN KEY(suite_id) REFERENCES vl_media_revision(id)
) ENGINE=InnoDB;

CREATE TABLE vl_media_run (
  id CHAR(32) PRIMARY KEY, job_id CHAR(32) NOT NULL, ordinal_no INT NOT NULL,
  case_no INT NOT NULL, slot CHAR(1) NOT NULL, round_no INT NOT NULL,
  scene_id CHAR(32) NOT NULL, baseline_id CHAR(32), previous_id CHAR(32),
  state VARCHAR(16) NOT NULL, outcome VARCHAR(24) NOT NULL, note VARCHAR(200) NOT NULL DEFAULT '',
  summary JSON, comparison JSON, checks JSON, evidence MEDIUMBLOB, evidence_hash CHAR(64),
  caller MEDIUMBLOB, assistant MEDIUMBLOB,
  updated TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  UNIQUE KEY media_item(job_id,ordinal_no), INDEX media_scene(scene_id,updated), INDEX media_status(outcome,updated),
  FOREIGN KEY(job_id) REFERENCES vl_media_job(id), FOREIGN KEY(scene_id) REFERENCES vl_media_revision(id)
) ENGINE=InnoDB;
