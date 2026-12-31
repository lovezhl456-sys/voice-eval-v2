-- 对通话列表可见的变更计数与业务写入同事务。未开始拨测的库保持空表。
CREATE TABLE vl_probe_change (
  singleton TINYINT PRIMARY KEY, revision BIGINT NOT NULL
);

-- 封存时的标识独立于录音内容。原件不可读或整条轨道丢失，也能查回原摘要与覆盖范围。
CREATE TABLE vl_probe_track_index (
  call_id CHAR(36) NOT NULL, role_name VARCHAR(16) NOT NULL,
  original_state VARCHAR(24) NOT NULL, samples INT NOT NULL, digest CHAR(64),
  ready_ms BIGINT, issue VARCHAR(160) NOT NULL DEFAULT '', checked_ms BIGINT,
  PRIMARY KEY(call_id,role_name), FOREIGN KEY(call_id) REFERENCES vl_probe_call(id)
);
INSERT INTO vl_probe_track_index(call_id,role_name,original_state,samples,digest,ready_ms)
SELECT call_id,role_name,state,samples,digest,ready_ms FROM vl_probe_track;

-- 调度器只在发出权已落账后重新评估剩余额度。可退回的单纯预留不提前耗尽计划。
ALTER TABLE vl_probe_plan ADD COLUMN quota_pending BOOLEAN NOT NULL DEFAULT FALSE;
