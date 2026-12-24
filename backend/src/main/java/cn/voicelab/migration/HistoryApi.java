package cn.voicelab.migration;

import java.util.*;
import cn.voicelab.common.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/archive")
public class HistoryApi {
    private final JdbcTemplate db;
    public HistoryApi(JdbcTemplate db){this.db=db;}

    @GetMapping public Object index(){
        return db.queryForList("SELECT route,title,category,recorded FROM vl_archive ORDER BY recorded DESC,route");
    }

    @GetMapping("/entry") public Object read(@RequestParam String path){
        var items=db.query("SELECT * FROM vl_archive WHERE route=?",(r,n)->Map.of(
                "title",r.getString("title"),"category",r.getString("category"),"recorded",r.getString("recorded"),
                "route",r.getString("route"),"data",Json.parse(r.getString("payload"))),path);
        if(items.isEmpty())throw new Problem(404,"找不到此历史记录，请核对导入范围和旧链接");
        return items.get(0);
    }
}
