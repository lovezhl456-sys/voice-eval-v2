package cn.voicelab.reports.endpoint;

import cn.voicelab.common.Json;
import cn.voicelab.jobs.Planner;
import cn.voicelab.library.Sample;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

/** 仅返回原用例在裁剪后客户声道上的判据。音频哈希仅用于批内去重，不随结果下发。 */
@Service
public final class FrozenWindows {
    private final JdbcTemplate db;
    private final Planner planner;
    public FrozenWindows(JdbcTemplate db,Planner planner){this.db=db;this.planner=planner;}

    public record Window(String sample,int clip,String lang,String source,String kind,int originMs,int durationMs){}
    public List<Window> read(String id){
        var plan=planner.get(id);
        require("FIXED".equals(plan.scope()),"判停分析仅支持固定录音");
        var windows=new LinkedHashSet<Window>();
        var clips=new HashMap<String,Integer>();
        var samples=plan.samples();
        if(samples.isEmpty())return List.of();
        String marks=String.join(",",Collections.nCopies(samples.size(),"?"));
        db.query("""
             SELECT s.id,s.spec,c.start_ms,a.payload->>'$.lang',
                    JSON_EXTRACT(a.payload,CONCAT('$.items[',c.position_no,']'))
             FROM vl_label_case c JOIN vl_sample s ON s.id=c.sample_id
             JOIN vl_annotation a ON a.id=c.annotation_id AND a.version=c.version
             WHERE s.source='USER' AND s.id IN (
             """+marks+") ORDER BY s.id,c.created,c.version,c.annotation_id",rs->{
                var spec=Json.read(rs.getString(2),Sample.Spec.class);
                if(spec.clips().size()!=1||rs.getString(5)==null)return;
                int clip=clips.computeIfAbsent(spec.clips().getFirst(),k->clips.size()+1);
                windows.addAll(extract(rs.getString(1),clip,spec,Json.parse(rs.getString(5)),rs.getInt(3),rs.getString(4)));
             },samples.toArray());
        return List.copyOf(windows);
    }

    // 对齐转用例当时的版本和选区，不把自动估算的续说终点或预标建议当成冻结句末。
    static List<Window> extract(String sample,int clip,Sample.Spec spec,JsonNode item,int from,String language){
        if(spec.rule()==null||spec.rule().isBlank()||item.path("machine").asBoolean())return List.of();
        var e=Json.parse(spec.rule()).path("labelEvent");
        String action=e.path("action").asText();
        int start=e.path("start").asInt(-1),end=e.path("end").asInt(-1);
        boolean confirmed=item.has("reviews")?item.at("/reviews/timing").asBoolean():
                Set.of("approved","timing").contains(item.path("status").asText());
        if(!confirmed||e.path("v").asInt()!=1||!action.equals(item.path("action").asText())||
            start<0||end>spec.durationMs()||start+from!=item.path("endMs").asInt(-1))return List.of();
        String source=switch(item.at("/reviewSources/timing").asText()){
            case "manual"->"manual";
            case "assisted"->"assisted";
            case "reference"->"reference";
            default->"unknown";
        };
        String lang=Objects.toString(language,"").toLowerCase(Locale.ROOT).split("[-_]",2)[0];
        if(!lang.matches("[a-z]{2,3}")||Set.of("und","unk").contains(lang))lang="";
        if("REPLY".equals(action)&&start==end)return List.of(new Window(sample,clip,lang,source,"end",start,0));
        if(!"WAIT".equals(action)||end-start<20||end+from!=item.path("untilMs").asInt(-1))return List.of();
        var pause=new Window(sample,clip,lang,source,"pause",start,end-start);
        int finish=e.path("resumeEnd").asInt(-1);
        if(e.path("requireReply").asBoolean()&&!e.path("pauseOnly").asBoolean()
                &&finish>=end+60&&finish<=spec.durationMs())
            return List.of(pause,new Window(sample,clip,lang,source,"end",finish,0));
        return List.of(pause);
    }
}
