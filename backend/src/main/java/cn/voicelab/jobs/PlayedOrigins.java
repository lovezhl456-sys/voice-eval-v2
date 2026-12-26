package cn.voicelab.jobs;

import cn.voicelab.common.Json;
import java.text.Normalizer;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

/** 使用同一事务登记原轨、实际输入及已知说话人。按键排序，让同源但不同组的并发提交互斥。 */
final class PlayedOrigins {
    private PlayedOrigins(){}
    static String normalize(String key){
        return Normalizer.normalize(key,Normalizer.Form.NFKC).strip().toLowerCase(Locale.ROOT);
    }
    static String speakerKey(String value){
        var who=normalize(value);
        // 合字等在规范化后可能超过已有的 128 字符列。新前缀不与用户输入的普通代号混用。
        return who.length()>126?"h:"+Json.digest(who):"s:"+who;
    }
    static Set<String> earlier(JdbcTemplate db,String job,List<HoldoutAudit.Source> sources){
        var keys=new TreeSet<String>();
        for(var row:sources){
            if(row.track()!=null&&!row.track().isBlank())keys.add("t:"+row.track());
            String who=normalize(row.speaker());
            if(!who.isBlank())keys.add(speakerKey(who));
        }
        if(keys.isEmpty())return Set.of();
        if(job!=null){
            db.batchUpdate("""
                INSERT INTO vl_played_origin(origin_key,first_job) VALUES(?,?)
                ON DUPLICATE KEY UPDATE first_job=first_job
                """,keys.stream().map(key->new Object[]{key,job}).toList());
        }
        var params=new ArrayList<>(keys);
        String marks=String.join(",",Collections.nCopies(params.size(),"?"));
        if(job!=null)params.add(job);
        var seen=db.query("SELECT origin_key FROM vl_played_origin WHERE origin_key IN ("+marks+")"+
                (job==null?"":" AND first_job<>? FOR UPDATE"),(r,i)->normalize(r.getString(1)),params.toArray());
        return new HashSet<>(seen);
    }
}
