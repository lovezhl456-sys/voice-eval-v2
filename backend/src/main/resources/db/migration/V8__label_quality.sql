-- 审核材料锁定在具体的标注版本。盲审意见仅追加，机器采纳单独存放，不修改人工参考。
CREATE TABLE vl_label_policy (
 id CHAR(36) PRIMARY KEY, scope_key CHAR(64) NOT NULL UNIQUE, config JSON NOT NULL,
 field_name VARCHAR(16) NOT NULL, risk_pct INT NOT NULL, sample_pct INT NOT NULL,
 epoch INT NOT NULL DEFAULT 1, state VARCHAR(16) NOT NULL, operator_name VARCHAR(60) NOT NULL, notice VARCHAR(255) NOT NULL,
 created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 INDEX policy_state(state)
) ENGINE=InnoDB;
CREATE TABLE vl_check_round (
 id CHAR(36) PRIMARY KEY, request_key VARCHAR(80) NOT NULL UNIQUE, request_hash CHAR(64) NOT NULL,
 title VARCHAR(120) NOT NULL, kind VARCHAR(16) NOT NULL, subject VARCHAR(16) NOT NULL,
 epoch INT NOT NULL DEFAULT 1, stratum VARCHAR(20) NOT NULL, pool_size INT NOT NULL, policy_id CHAR(36),
 seat_a CHAR(36) NOT NULL UNIQUE, seat_b CHAR(36) NOT NULL UNIQUE,
 reviewer_a VARCHAR(60), reviewer_b VARCHAR(60),
 created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY (policy_id) REFERENCES vl_label_policy(id)
) ENGINE=InnoDB;
CREATE TABLE vl_check_item (
 id CHAR(36) PRIMARY KEY, round_id CHAR(36) NOT NULL, seq INT NOT NULL,
 annotation_id VARCHAR(100) NOT NULL, version INT NOT NULL, position_no INT NOT NULL,
 family_key CHAR(64) NOT NULL, task JSON NOT NULL, state VARCHAR(18) NOT NULL,
 decision JSON, matches_reference BOOLEAN,
 created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 UNIQUE KEY checked_seq(round_id,seq), INDEX checked_doc(annotation_id,version,position_no),
 FOREIGN KEY (round_id) REFERENCES vl_check_round(id),
 FOREIGN KEY (annotation_id,version) REFERENCES vl_annotation(id,version)
) ENGINE=InnoDB;
CREATE TABLE vl_check_vote (
 item_id CHAR(36) NOT NULL, seat VARCHAR(8) NOT NULL, stage VARCHAR(12) NOT NULL,
 reviewer VARCHAR(60) NOT NULL, choice JSON NOT NULL, elapsed_ms INT NOT NULL,
 created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(item_id,seat,stage), FOREIGN KEY(item_id) REFERENCES vl_check_item(id)
) ENGINE=InnoDB;
CREATE TABLE vl_label_pick (
 policy_id CHAR(36) NOT NULL, epoch INT NOT NULL, annotation_id VARCHAR(100) NOT NULL, version INT NOT NULL, position_no INT NOT NULL,
 family_key CHAR(64) NOT NULL, prediction JSON NOT NULL, check_item CHAR(36),
 created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 PRIMARY KEY(policy_id,annotation_id,version,position_no), INDEX pick_doc(annotation_id,version),
 FOREIGN KEY (policy_id) REFERENCES vl_label_policy(id),
 FOREIGN KEY (annotation_id,version) REFERENCES vl_annotation(id,version),
 FOREIGN KEY (check_item) REFERENCES vl_check_item(id)
) ENGINE=InnoDB;
CREATE TABLE vl_policy_history (
 id BIGINT PRIMARY KEY AUTO_INCREMENT, policy_id CHAR(36) NOT NULL, state VARCHAR(16) NOT NULL,
 operator_name VARCHAR(60) NOT NULL, note VARCHAR(255) NOT NULL,
 created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 FOREIGN KEY (policy_id) REFERENCES vl_label_policy(id)
) ENGINE=InnoDB;
