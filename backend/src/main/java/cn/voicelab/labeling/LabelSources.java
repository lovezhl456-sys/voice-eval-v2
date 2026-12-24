package cn.voicelab.labeling;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class LabelSources {
    public record FromCall(Labels.Import settings,String run){}
    private final Labels labels;
    private final JdbcTemplate db;
    private final AudioStore audio;
    public LabelSources(Labels labels,JdbcTemplate db,AudioStore audio){this.labels=labels;this.db=db;this.audio=audio;}
    @Transactional
    public Object upload(Labels.Import settings,String title,byte[] customer,byte[] peer){
        var a=Audio.labelInput(customer);
        var b=peer==null?null:Audio.labelInput(peer);
        if(b!=null)require(a.length==b.length&&!Arrays.equals(a,b),"两轨应同步、等长且内容不同，请检查声道");
        String track=audio.save(a),other=b==null?"":audio.save(b);
        String id=labels.createTrack(settings,title,track,track,other,a.length/16,"upload");
        return Map.of("ids",List.of(id));
    }
    private static final String CALLS="""
        SELECT r.id,r.sample_id,LEFT(CONCAT(j.title,' · ',s.title,' · ',r.slot,'/',r.round_no),180) title,
            r.caller,r.assistant,s.source,j.created
        FROM vl_run r JOIN vl_sample s ON s.id=r.sample_id JOIN vl_job j ON j.id=r.job_id
        WHERE r.status='DONE' AND r.caller IS NOT NULL AND r.assistant IS NOT NULL
           AND r.reused_id IS NULL AND s.source IN ('USER','LIVE')
        """;
    public Object calls(String query){
        require(query.length()<=160,"搜索词过长");
        return db.queryForList(CALLS+" AND LOCATE(?,CONCAT_WS(' ',j.title,s.title,r.id))>0 ORDER BY j.created DESC,r.ordinal_no LIMIT 100",query);
    }
    @Transactional
    public Object fromCall(FromCall input){
        var cfg=input.settings();
        require(cfg!=null&&"evaluation".equals(cfg.split())&&!cfg.allowed(),"从工作台复听带入的材料仅供评测");
        var rows=db.queryForList(CALLS+" AND r.id=?",input.run());
        require(rows.size()==1,"请选择已完成的自有双轨通话");
        var r=rows.getFirst();
        String track=r.get("caller").toString(),other=r.get("assistant").toString();
        int length=Audio.annotationTrack(audio.file(track)).length;
        require(length==Audio.annotationTrack(audio.file(other)).length,"工作台的两路录音长度不同，请先同步");
        String id=labels.createTrack(cfg,r.get("title").toString(),r.get("sample_id").toString(),track,other,length/16,"call");
        return Map.of("ids",List.of(id));
    }
}
