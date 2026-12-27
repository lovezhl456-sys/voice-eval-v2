package cn.voicelab.reports;

import cn.voicelab.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class Snapshots {
    private final JdbcTemplate db;
    public Snapshots(JdbcTemplate db){this.db=db;}
    public String save(String kind,String title,Object payload){
        var id=UUID.randomUUID().toString();
        db.update("INSERT INTO vl_snapshot(id,kind,title,payload) VALUES(?,?,?,?)",
                id,kind,Problem.label(title,160,"快照名"),Json.write(payload));
        return id;
    }
    public List<Map<String,Object>> list(String kind){
        return db.queryForList("""
            SELECT id,kind,title,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%sZ') created
            FROM vl_snapshot WHERE kind=? ORDER BY vl_snapshot.created DESC,vl_snapshot.id DESC
            """,kind);
    }
    public com.fasterxml.jackson.databind.JsonNode get(String kind,String id){
        var rows=db.queryForList("SELECT payload FROM vl_snapshot WHERE kind=? AND id=?",String.class,kind,id);
        if(rows.isEmpty())throw new Problem(404,"快照不存在");
        return Json.parse(rows.get(0));
    }
}
