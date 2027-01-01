-- 新通话在封存报告的同一事务写入时序摘要。旧报告仅在读取时按原证据展示，不回填推测值。
ALTER TABLE vl_probe_call ADD COLUMN timing_summary TEXT;
