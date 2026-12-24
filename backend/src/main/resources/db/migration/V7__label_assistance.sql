-- 预标任务与人工标注分开。片段逐个提交，失败后只继续同一版本、同一提取配置的剩余项。
CREATE TABLE vl_label_task (
 id CHAR(36) PRIMARY KEY, annotation_id VARCHAR(100) NOT NULL, base_version INT NOT NULL,
 request_id VARCHAR(80) NOT NULL, engine VARCHAR(16) NOT NULL, state VARCHAR(16) NOT NULL,
 total INT NOT NULL DEFAULT 0, done INT NOT NULL DEFAULT 0, output_version INT NULL,
 metadata JSON NULL, notice VARCHAR(240) NOT NULL DEFAULT '',
 created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 UNIQUE KEY label_request(annotation_id, request_id),
 INDEX label_queue(state,created), INDEX label_tasks(annotation_id,created),
 FOREIGN KEY (annotation_id,base_version) REFERENCES vl_annotation(id,version)
) ENGINE=InnoDB;
CREATE TABLE vl_label_chunk (
 task_id CHAR(36) NOT NULL, position_no INT NOT NULL, payload JSON NOT NULL,
 PRIMARY KEY(task_id,position_no), FOREIGN KEY(task_id) REFERENCES vl_label_task(id)
) ENGINE=InnoDB;
-- 同一题可由多个审核版本追溯，配对指纹不含本表中的人员或备注。
CREATE TABLE vl_label_case (
 annotation_id VARCHAR(100) NOT NULL, version INT NOT NULL, position_no INT NOT NULL,
 sample_id VARCHAR(80) NOT NULL, start_ms INT NOT NULL, end_ms INT NOT NULL,
 created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(annotation_id,version,position_no,sample_id), INDEX label_sample(sample_id),
 FOREIGN KEY (annotation_id,version) REFERENCES vl_annotation(id,version),
 FOREIGN KEY (sample_id) REFERENCES vl_sample(id)
) ENGINE=InnoDB;
