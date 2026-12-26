-- 独立录音可能切成不同选区，同一说话人也可能跨组出现。只索引回放依据，不包含转写或评语。
CREATE TABLE vl_played_origin (
  origin_key VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci PRIMARY KEY,
  first_job CHAR(36) NOT NULL
) ENGINE=InnoDB;

-- 历史记录按首次提交登记，包含已排队或中止的任务，与留出组的使用口径一致。
INSERT INTO vl_played_origin(origin_key,first_job)
SELECT origin_key COLLATE utf8mb4_0900_as_ci,SUBSTRING_INDEX(MIN(CONCAT(j.created,'/',j.id)),'/',-1)
FROM (
  SELECT CONCAT('t:',c.clip) AS origin_key,s.id AS sample_id
  FROM vl_sample s JOIN JSON_TABLE(s.spec,'$.clips[*]' COLUMNS(clip VARCHAR(80) PATH '$')) c
  UNION ALL
  SELECT CONCAT('t:',a.payload->>'$.track'),l.sample_id FROM vl_label_case l
    JOIN vl_annotation a ON a.id=l.annotation_id AND a.version=l.version
  UNION ALL
  SELECT CONCAT('s:',LOWER(TRIM(a.payload->>'$.speaker'))),l.sample_id FROM vl_label_case l
    JOIN vl_annotation a ON a.id=l.annotation_id AND a.version=l.version
) origins
JOIN vl_run r ON r.sample_id=origins.sample_id AND r.reused_id IS NULL
JOIN vl_job j ON j.id=r.job_id AND j.scope='FIXED'
WHERE CHAR_LENGTH(origin_key)>2
GROUP BY origin_key COLLATE utf8mb4_0900_as_ci;
