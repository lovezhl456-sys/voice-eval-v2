package cn.voicelab.answers;

import cn.voicelab.audio.AudioStore;
import cn.voicelab.common.*;
import cn.voicelab.evaluation.*;
import cn.voicelab.library.Sample;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

// 外部只给已采集的通话 ID。判读器不能接触标注参考、任务指令、系统自报文字或原结论。
@Component
public final class AnswerSources {
    private final JdbcTemplate db;
    private final AudioStore audio;
    public AnswerSources(JdbcTemplate db,AudioStore audio){this.db=db;this.audio=audio;}
    public record Source(String id,int version,int index,int fromMs,int toMs){}
    public record Scan(String id,String sample,Source source,String action,boolean required,boolean extended,String captureEnd,
                       int clipMs,int durationMs,Signal customer,Signal assistant,String channel,boolean cut,
                       String evidence,boolean ready,String notice){}
    record Input(String id,String sample,String fingerprint,Sample.Spec spec,String lang,Source source,
                 String status,String caller,String assistant,String mixed,int durationMs,boolean reported,boolean permitted,
                 String captureEnd){}
    record Checked(Scan scan,Input input,RecordedTracks tracks){}

    static void validate(List<String> ids,int limit){
        require(ids!=null&&!ids.isEmpty()&&ids.size()<=limit&&new HashSet<>(ids).size()==ids.size()
            &&ids.stream().allMatch(id->id!=null&&id.matches("[a-zA-Z0-9_-]{1,36}")),
            "请一次选择 1 至 "+limit+" 个不同的通话");
    }
    public List<Scan> scan(List<String> ids){return inspect(ids,false);}
    public boolean uniqueSource(Scan scan){
        return scan.source()!=null&&db.queryForObject(
                "SELECT COUNT(*) FROM vl_label_case WHERE sample_id=?",Integer.class,scan.sample())==1;
    }
    List<Scan> inspect(List<String> ids,boolean strict){
        validate(ids,24);
        var inputs=load(ids);
        var result=new ArrayList<Scan>();
        for(String id:ids){
            var scan=read(id,inputs.get(id)).scan();
            require(!strict||scan.ready(),scan.notice().isBlank()?"请只选择需要回答且有双轨声音的通话":scan.notice());
            result.add(scan);
        }
        return result;
    }
    Checked get(String id){
        validate(Collections.singletonList(id),1);
        return read(id,load(List.of(id)).get(id));
    }
    Map<String,Input> load(List<String> ids){
        var all=db.query("""
                SELECT r.id,r.status,r.caller,r.assistant,r.mixed,r.result->>'$.durationMs' duration_ms,
                  LENGTH(TRIM(COALESCE(r.result->>'$.answer',''))) > 0 AND JSON_TYPE(r.result->'$.answer')='STRING' reported,
                  s.id sid,s.fingerprint,s.spec,c.annotation_id,c.version,c.position_no,c.start_ms,c.end_ms,
                  CASE WHEN s.spec->>'$.rule' LIKE '%"captureReply":true%' THEN
                    JSON_UNQUOTE(JSON_EXTRACT(r.result,JSON_UNQUOTE(JSON_SEARCH(r.result,'one','label.capture.%',NULL,'$.events[*].type'))))
                  END capture_end,
                  a.payload->>'$.lang' lang,
                  a.payload->>'$.split' IN ('dev','evaluation','holdout') AND a.payload->>'$.allowed'='false' permitted
                FROM vl_run r JOIN vl_job j ON j.id=r.job_id JOIN vl_sample s ON s.id=r.sample_id
                JOIN vl_label_case c ON c.sample_id=s.id
                JOIN vl_annotation a ON a.id=c.annotation_id AND a.version=c.version AND a.kind='annotation'
                WHERE s.source='USER' AND s.mode='SINGLE' AND j.scope='FIXED' AND r.reused_id IS NULL AND r.id IN (
                """+String.join(",",Collections.nCopies(ids.size(),"?"))+") ORDER BY c.created,c.version,c.annotation_id,c.position_no",
                (rs,n)->new Input(rs.getString("id"),rs.getString("sid"),rs.getString("fingerprint"),
                    Json.read(rs.getString("spec"),Sample.Spec.class),rs.getString("lang"),
                    new Source(rs.getString("annotation_id"),rs.getInt("version"),rs.getInt("position_no"),
                            rs.getInt("start_ms"),rs.getInt("end_ms")),rs.getString("status"),
                    rs.getString("caller"),rs.getString("assistant"),rs.getString("mixed"),rs.getInt("duration_ms"),
                    rs.getBoolean("reported"),rs.getBoolean("permitted"),
                    Objects.toString(rs.getString("capture_end"),"").replace("label.capture.","")),ids.toArray());
        var inputs=new HashMap<String,Input>();
        for(var row:all){
            if(!inputs.containsKey(row.id()))inputs.put(row.id(),row);
            var first=inputs.get(row.id());
            if(first!=null&&(!row.permitted()||!Objects.equals(first.lang(),row.lang())))inputs.put(row.id(),null);
        }
        return inputs;
    }
    private Checked unavailable(String id,Input x,String action,boolean required,boolean extended,String reason){
        var scan=new Scan(id,x==null?"":x.sample(),x==null?null:x.source(),action,required,extended,"",
                x==null?0:x.spec().durationMs(),x==null?0:x.durationMs(),null,null,"UNAVAILABLE",false,"",false,reason);
        return new Checked(scan,x,null);
    }
    private Checked read(String id,Input x){return read(id,x,null);}
    // 只读概览允许复用已核验的声音测量，提交、预览、人工复核始终重读完整音轨。
    record Measurement(Signal customer,Signal assistant){}
    Checked read(String id,Input x,Measurement measured){
        if(x==null||!x.permitted())return unavailable(id,null,"",false,false,"未找到唯一语种且允许评测的标注回放");
        String action="";
        boolean required=false,extended=false;
        try{
            var rule=Json.parse(x.spec().rule()).path("labelEvent");
            require(rule.path("v").asInt()==1,"不支持该判据版本");
            action=rule.path("action").asText();
            required=action.equals("REPLY")||action.equals("WAIT")&&rule.path("requireReply").asBoolean();
            extended=rule.path("captureReply").asBoolean();
            if(!required)return unavailable(id,x,action,false,false,switch(action){
                case "WAIT" -> "原题只测等待。可从话轮复核生成等待后接话题";
                case "ASR" -> "原话识别题不要求助手回答";
                default -> "该题仅核对话轮动作";
            });
            require("DONE".equals(x.status())&&x.caller()!=null&&x.assistant()!=null,"未完成双轨采集");
            require(x.source().toMs()-x.source().fromMs()==x.spec().durationMs(),"标注选区与用例时长不符");
            RecordedTracks tracks=null;
            if(measured==null){
                tracks=RecordedTracks.read(audio,x.spec(),x.caller(),x.assistant(),x.durationMs());
                tracks.checkPadding();
                measured=new Measurement(Signal.of(tracks.clip()),Signal.of(tracks.assistant()));
            }
            var q=measured.customer();
            var a=measured.assistant();
            String channel=a.audible()?(x.reported()?"BOTH":"AUDIO_ONLY"):(x.reported()?"TEXT_ONLY":"NO_AUDIO");
            String token=Json.digest(Arrays.asList("answer-v1",id,x.sample(),x.fingerprint(),x.spec().clips(),x.spec().rule(),
                    x.caller(),x.assistant(),x.durationMs(),x.lang(),x.source()));
            String note=!q.audible()?"客户选区未检出持续声音，请复听原声":
                    !a.audible()?(x.reported()?"系统有回答文字，助手轨未检出持续声音":"助手轨未检出持续声音，请先复听"):
                    x.durationMs()>120000?"整轨超过 120 秒，仅支持人工核对":
                    x.lang()==null||!x.lang().matches("[a-zA-Z-]{2,15}")?"未确认录音语种，仅支持人工核对":"";
            var scan=new Scan(id,x.sample(),x.source(),action,true,extended,x.captureEnd(),x.spec().durationMs(),x.durationMs(),
                    q,a,channel,a.cut()||"LIMIT".equals(x.captureEnd()),token,note.isEmpty(),note);
            return new Checked(scan,x,tracks);
        }catch(Problem|IllegalArgumentException ex){
            return unavailable(id,x,action,required,extended,ex.getMessage()+"，请核对原始记录");
        }
    }
}
