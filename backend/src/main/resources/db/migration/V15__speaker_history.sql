-- 一个说话人代号可关联多条原声，同一原声也可能补登记或更正代号。
-- 只增加查询用的索引，不改动历史标注和任务结果。版本追加时，索引随行自动更新。
ALTER TABLE vl_annotation
    ADD COLUMN source_track VARCHAR(80) GENERATED ALWAYS AS
        (IF(kind='annotation',payload->>'$.track',NULL)) VIRTUAL,
    ADD COLUMN speaker_group VARCHAR(60) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_ci GENERATED ALWAYS AS
        (IF(kind='annotation',NULLIF(LOWER(TRIM(payload->>'$.speaker')),''),NULL)) VIRTUAL,
    ADD INDEX annotation_by_track(source_track,speaker_group),
    ADD INDEX annotation_by_speaker(speaker_group,source_track);
