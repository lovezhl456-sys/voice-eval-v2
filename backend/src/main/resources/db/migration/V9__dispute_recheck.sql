-- 每次复判单独留痕，不参与校准分母，也不构成第三张人工票。
CREATE TABLE vl_check_replay (
 id CHAR(36) PRIMARY KEY, item_id CHAR(36) NOT NULL, request_key VARCHAR(80) NOT NULL UNIQUE,
 engine VARCHAR(16) NOT NULL, context_name VARCHAR(16) NOT NULL, state VARCHAR(16) NOT NULL,
 notice VARCHAR(255) NOT NULL DEFAULT '', result JSON,
 created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
 INDEX dispute_queue(state,created), INDEX dispute_item(item_id,created),
 FOREIGN KEY(item_id) REFERENCES vl_check_item(id)
) ENGINE=InnoDB;
