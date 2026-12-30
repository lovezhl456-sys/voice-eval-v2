-- 固定拨测的快照、授权和音轨与旧评测分开。所有 *_ms 瞬时为 UTC 毫秒。
CREATE TABLE vl_probe_line (
  revision CHAR(64) PRIMARY KEY, config TEXT NOT NULL, created TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3)
);
CREATE TABLE vl_probe_target (
  id CHAR(36) PRIMARY KEY, revision INT NOT NULL, modified TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3)
);
CREATE TABLE vl_probe_address (
  id CHAR(36) NOT NULL, revision INT NOT NULL, address TEXT NOT NULL,
  PRIMARY KEY(id,revision), FOREIGN KEY(id) REFERENCES vl_probe_target(id)
);
-- 独立地址空间，不能通过普通评测 /audio 读取。
CREATE TABLE vl_probe_clip (
  id CHAR(36) PRIMARY KEY, metadata TEXT NOT NULL, original LONGBLOB NOT NULL, pcm LONGBLOB NOT NULL,
  created TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3)
);
CREATE TABLE vl_probe_flow (
  id CHAR(36) PRIMARY KEY, revision INT NOT NULL
);
CREATE TABLE vl_probe_version (
  id CHAR(36) NOT NULL, revision INT NOT NULL, manifest MEDIUMTEXT NOT NULL, pcm LONGBLOB NOT NULL,
  created TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY(id,revision), FOREIGN KEY(id) REFERENCES vl_probe_flow(id)
);
CREATE TABLE vl_probe_draft (
  id CHAR(36) PRIMARY KEY, revision INT NOT NULL, draft MEDIUMTEXT NOT NULL, modified TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3)
);
CREATE TABLE vl_probe_plan (
  id CHAR(36) PRIMARY KEY, revision INT NOT NULL, target_id CHAR(36) NOT NULL,
  state VARCHAR(32) NOT NULL, next_ms BIGINT, notice VARCHAR(300) NOT NULL DEFAULT '',
  modified TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP(3), INDEX(state,next_ms), INDEX(target_id,state)
);
CREATE TABLE vl_probe_schedule (
  id CHAR(36) NOT NULL, revision INT NOT NULL, spec MEDIUMTEXT NOT NULL, binding MEDIUMTEXT NOT NULL,
  PRIMARY KEY(id,revision), FOREIGN KEY(id) REFERENCES vl_probe_plan(id)
);
CREATE TABLE vl_probe_grant (
  id CHAR(36) PRIMARY KEY, plan_id CHAR(36) NOT NULL, revision INT NOT NULL, grantor VARCHAR(48) NOT NULL,
  from_ms BIGINT NOT NULL, until_ms BIGINT NOT NULL, revoked_ms BIGINT, fingerprint CHAR(64) NOT NULL,
  INDEX(plan_id,revision,revoked_ms), FOREIGN KEY(plan_id,revision) REFERENCES vl_probe_schedule(id,revision)
);
CREATE TABLE vl_probe_confirmation (
  ref CHAR(36) PRIMARY KEY, fingerprint CHAR(64) NOT NULL, expires_ms BIGINT NOT NULL, used_by CHAR(36),
  INDEX(expires_ms)
);
-- 一次键只产生一个触发。定点和周期还要按同一计划的 UTC 瞬时去重。
CREATE TABLE vl_probe_trigger (
  id CHAR(36) PRIMARY KEY, request_key VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin UNIQUE NOT NULL,
  fingerprint CHAR(64) NOT NULL, kind VARCHAR(12) NOT NULL, target_id CHAR(36) NOT NULL, binding MEDIUMTEXT NOT NULL,
  plan_id CHAR(36), revision INT, grant_id CHAR(36), due_ms BIGINT NOT NULL, latest_ms BIGINT NOT NULL,
  state VARCHAR(32) NOT NULL, reason VARCHAR(300) NOT NULL DEFAULT '', created_ms BIGINT NOT NULL,
  stop_requested BOOLEAN NOT NULL DEFAULT FALSE, slot_count INT NOT NULL DEFAULT 1, last_due_ms BIGINT,
  UNIQUE(plan_id,due_ms), INDEX(state,due_ms), INDEX(target_id,state), INDEX(created_ms),
  FOREIGN KEY(grant_id) REFERENCES vl_probe_grant(id), FOREIGN KEY(plan_id,revision) REFERENCES vl_probe_schedule(id,revision)
);
-- 领取时先预留；进入 SENDING 后，除非有未发送证据，否则中断也保留预留。
CREATE TABLE vl_probe_intent (
  id CHAR(36) PRIMARY KEY, request_id CHAR(36) UNIQUE NOT NULL, owner_id CHAR(36) NOT NULL,
  plan_id CHAR(36), local_day DATE NOT NULL, amount_micros BIGINT NOT NULL, state VARCHAR(24) NOT NULL,
  created_ms BIGINT NOT NULL, sending_ms BIGINT, dial_ms BIGINT,
  INDEX(plan_id,local_day,state), FOREIGN KEY(request_id) REFERENCES vl_probe_trigger(id)
);
CREATE TABLE vl_probe_call (
  seq BIGINT AUTO_INCREMENT PRIMARY KEY, id CHAR(36) UNIQUE NOT NULL, request_id CHAR(36) UNIQUE NOT NULL,
  intent_id CHAR(36) UNIQUE NOT NULL, plan_id CHAR(36), source_id CHAR(36), kind VARCHAR(12) NOT NULL,
  target_id CHAR(36) NOT NULL, target_rev INT NOT NULL, target_name VARCHAR(120) NOT NULL,
  ip VARCHAR(15) NOT NULL, port INT NOT NULL, extension VARCHAR(40) NOT NULL, uri VARCHAR(96) NOT NULL,
  flow_id CHAR(36) NOT NULL, flow_rev INT NOT NULL, title VARCHAR(160) NOT NULL,
  codec VARCHAR(8) NOT NULL, due_ms BIGINT NOT NULL, started_ms BIGINT NOT NULL, dial_ms BIGINT, connected_ms BIGINT,
  ended_ms BIGINT, result VARCHAR(32) NOT NULL DEFAULT 'DIALING', delivery VARCHAR(32) NOT NULL DEFAULT 'NOT_STARTED',
  observation VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN', recording VARCHAR(24) NOT NULL DEFAULT 'PENDING',
  sent INT NOT NULL DEFAULT 0, total INT NOT NULL, notice VARCHAR(300) NOT NULL DEFAULT '',
  detail MEDIUMTEXT, progress TEXT, updated_ms BIGINT NOT NULL, event_seq INT NOT NULL DEFAULT 0,
  INDEX(started_ms,id), INDEX(target_id,started_ms), INDEX(plan_id,started_ms), INDEX(flow_id,flow_rev,started_ms),
  INDEX(ip,port,extension), INDEX(result,started_ms),
  FOREIGN KEY(request_id) REFERENCES vl_probe_trigger(id), FOREIGN KEY(intent_id) REFERENCES vl_probe_intent(id),
  FOREIGN KEY(target_id,target_rev) REFERENCES vl_probe_address(id,revision),
  FOREIGN KEY(flow_id,flow_rev) REFERENCES vl_probe_version(id,revision)
);
CREATE TABLE vl_probe_event (
  call_id CHAR(36) NOT NULL, seq INT NOT NULL, at_ms BIGINT NOT NULL, frame_no INT, kind VARCHAR(48) NOT NULL,
  data TEXT NOT NULL, PRIMARY KEY(call_id,seq), FOREIGN KEY(call_id) REFERENCES vl_probe_call(id)
);
CREATE TABLE vl_probe_track (
  call_id CHAR(36) NOT NULL, role_name VARCHAR(16) NOT NULL, state VARCHAR(24) NOT NULL,
  samples INT NOT NULL, digest CHAR(64), ready_ms BIGINT, wav LONGBLOB, peaks MEDIUMTEXT,
  PRIMARY KEY(call_id,role_name), FOREIGN KEY(call_id) REFERENCES vl_probe_call(id)
);
