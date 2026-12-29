-- 停止或中断后，仅状态不能区分已领取与尚在排队。保留实际启动的时刻，不回填历史时间。
ALTER TABLE vl_media_run ADD COLUMN started_at TIMESTAMP(3) NULL DEFAULT NULL;
