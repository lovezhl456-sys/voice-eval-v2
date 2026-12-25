package cn.voicelab.reports;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import cn.voicelab.evaluation.*;
import cn.voicelab.library.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

// 查看时在内存复算，既不创建通话也不改动已发布的报告、听评或标注。
@Service
public final class TimingReview {
    private final JdbcTemplate db;
    private final AudioStore audio;
    public TimingReview(JdbcTemplate db,AudioStore audio){this.db=db;this.audio=audio;}

    public List<Map<String,Object>> batches(){
        return db.queryForList("""
            SELECT j.id,j.title,j.status,j.plan->>'$.rules' rules,
              DATE_FORMAT(j.created,'%Y-%m-%dT%H:%i:%sZ') created, COUNT(DISTINCT r.sample_id) casesCount
            FROM vl_job j JOIN vl_run r ON j.id=r.job_id
            WHERE j.scope='FIXED' AND j.status IN ('COMPLETED','PARTIAL','INTERRUPTED','FAILED','CANCELLED')
              AND EXISTS (SELECT 1 FROM vl_label_case c JOIN vl_sample s ON s.id=c.sample_id
                WHERE c.sample_id=r.sample_id AND CASE WHEN JSON_VALID(s.spec->>'$.rule')
                THEN JSON_UNQUOTE(JSON_EXTRACT(s.spec->>'$.rule','$.labelEvent.action')) <> 'ASR' ELSE FALSE END)
            GROUP BY j.id ORDER BY j.created DESC,j.id LIMIT 80
            """);
    }
    public record Source(String id,int version,int position,int fromMs){}
    public record Waves(int[] customer,int[] assistant){}
    public record Check(String id,String action,int startMs,int endMs,Source source,TurnTiming.Review timing,Waves waves,String notice){}
    private record Run(String id,String status,Sample sample,Observation observation,String caller,String assistant,Source source){}

    public List<Check> review(List<String> ids){
        require(ids!=null && !ids.isEmpty() && ids.size()<=12 && ids.stream().allMatch(id->id!=null && id.length()<=80)
                && new HashSet<>(ids).size()==ids.size(),"请一次选择 1 至 12 通不同的标注回放");
        var rows=db.query("""
                SELECT r.id,r.status,r.result,r.caller,r.assistant,
                  s.id sid,s.title,s.mode,s.fingerprint,s.spec,s.source,
                  a.annotation_id,a.version,a.position_no,a.start_ms
                FROM vl_run r JOIN vl_sample s ON s.id=r.sample_id
                LEFT JOIN vl_label_case a ON a.sample_id=s.id
                WHERE s.source='USER' AND r.id IN (
                """+String.join(",",Collections.nCopies(ids.size(),"?"))+") ORDER BY a.created,a.version,a.annotation_id",
                (rs,n)->{
                    String observation=rs.getString("result"),source=rs.getString("annotation_id");
                    var sample=new Sample(rs.getString("sid"),rs.getString("title"),rs.getString("mode"),
                            rs.getString("fingerprint"),Json.read(rs.getString("spec"),Sample.Spec.class),"USER",null);
                    return new Run(rs.getString("id"),rs.getString("status"),sample,
                            observation==null?null:Json.read(observation,Observation.class),
                            rs.getString("caller"),rs.getString("assistant"),source==null?null:
                            new Source(source,rs.getInt("version"),rs.getInt("position_no"),rs.getInt("start_ms")));
                },ids.toArray());
        var calls=new HashMap<String,Run>();
        for(var row:rows)calls.putIfAbsent(row.id(),row);
        return ids.stream().map(id->check(id,calls.get(id))).toList();
    }
    private short[] verified(String id){
        var wav=audio.file(id);
        require(Json.hash(wav).equals(id),"音轨完整性核对失败");
        return Audio.annotationTrack(wav);
    }
    // 浏览器只取两排波峰。选中录音后才由音频控件读取要听的声道。
    private static int[] peaks(short[] pcm){
        int[] out=new int[360];
        for(int i=0;i<out.length;i++){
            int high=0;
            int end=(int)((long)(i+1)*pcm.length/out.length);
            for(int k=(int)((long)i*pcm.length/out.length);k<end;k++)high=Math.max(high,Math.abs(pcm[k]));
            out[i]=(int)Math.round(100*Math.sqrt(high/32768.0));
        }
        return out;
    }
    private Check check(String id,Run run){
        if(run==null || run.source()==null)
            return new Check(id,"",0,0,null,null,null,"找不到原始标注或通话");
        var sample=run.sample();
        var e=Json.parse(sample.spec().rule()).path("labelEvent");
        String action=e.path("action").asText();
        int start=e.path("start").asInt(),end=e.path("end").asInt();
        if(!"DONE".equals(run.status())||run.observation()==null||run.caller()==null||run.assistant()==null)
            return new Check(id,action,start,end,run.source(),null,null,"未完成双轨采集，不纳入复算");
        try{
            short[] caller=verified(run.caller()),bot=verified(run.assistant());
            require(caller.length==bot.length && caller.length/16==run.observation().durationMs(),"通话时长与记录不符");
            int length=sample.spec().durationMs()*16;
            require(caller.length>=length && sample.spec().clips().size()==1 &&
                    Json.hash(Audio.wav(Arrays.copyOf(caller,length))).equals(sample.spec().clips().getFirst()),
                    "客户轨与冻结的用例选区不符");
            var waves=new Waves(peaks(caller),peaks(bot));
            if(!TurnTiming.applies(sample))
                return new Check(id,action,start,end,run.source(),null,waves,"ASR".equals(action)?"识别题沿用原始文字判据":"接话题沿用原始句末与回答判据");
            return new Check(id,action,start,end,run.source(),TurnTiming.review(sample,caller,bot,run.observation().events()),waves,"");
        }catch(Problem|IllegalArgumentException ex){
            return new Check(id,action,start,end,run.source(),null,null,ex.getMessage()+"，无法复算");
        }
    }
}
