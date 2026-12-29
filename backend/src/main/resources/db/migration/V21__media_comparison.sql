-- 手工保存的双侧对照保持原投递关联，不能随页面选择覆盖。
CREATE TABLE vl_media_comparison (
  id CHAR(32) PRIMARY KEY,
  left_run CHAR(32) NOT NULL, right_run CHAR(32) NOT NULL,
  left_hash CHAR(64) NOT NULL, right_hash CHAR(64) NOT NULL,
  result JSON NOT NULL, created TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX media_comparison_recent(created,id),
  FOREIGN KEY(left_run) REFERENCES vl_media_run(id), FOREIGN KEY(right_run) REFERENCES vl_media_run(id)
) ENGINE=InnoDB;
