package cn.voicelab.labeling;

import org.springframework.jdbc.core.JdbcTemplate;

// 版本只追加。先锁住已有首版再倒序读取最新版，防止两个写入者各自持有末尾间隙锁，均无法插入。
// 必须在更新标注或核对来源的同一事务内调用。多份录音由调用方按 id 升序领取。
public final class LabelVersions {
    private LabelVersions(){}
    static void anchor(JdbcTemplate db,String id){
        db.queryForList("SELECT version FROM vl_annotation WHERE id=? ORDER BY version ASC LIMIT 1 FOR UPDATE",
                Integer.class,id);
    }
    public static int lockCurrent(JdbcTemplate db,String id){
        anchor(db,id);
        var row=db.queryForList("""
                SELECT version FROM vl_annotation WHERE id=? AND kind='annotation' ORDER BY version DESC LIMIT 1 FOR UPDATE
                """,Integer.class,id);
        return row.isEmpty()?0:row.getFirst();
    }
}
