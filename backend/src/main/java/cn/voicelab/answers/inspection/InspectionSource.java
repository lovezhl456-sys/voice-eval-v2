package cn.voicelab.answers.inspection;

import cn.voicelab.audio.AudioStore;
import cn.voicelab.common.Json;
import cn.voicelab.evaluation.Observation;
import cn.voicelab.library.Sample;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import static cn.voicelab.common.Problem.require;

/** 只沿原投递读取。旧语料的容器摘要与转码后的 WAV 摘要可能不同，按实际投递 PCM 逐样点核对。 */
@Repository
class InspectionSource {
    private final JdbcTemplate db;
    private final AudioStore audio;

    InspectionSource(JdbcTemplate db,AudioStore audio){this.db=db;this.audio=audio;}
    record Input(String id,String job,String target,String sample,String fingerprint,String mode,
                 String type,String status,String caller,String assistant,Sample.Spec spec,Observation result,
                 boolean allowed,String stamp) {
        boolean eligible(){
            return allowed && status.equals("DONE") && caller!=null && assistant!=null && result!=null
                    && result.durationMs()>0 && result.durationMs()<=240000 && !type.equals("ASR");
        }
    }

    static String type(String mode,Sample.Spec spec){
        if("HOLD".equals(mode))return "HOLD";
        if(spec.rule()!=null&&spec.rule().contains("\"labelEvent\"")){
            var e=Json.parse(spec.rule()).path("labelEvent");
            return switch(e.path("action").asText()){
                case "WAIT" -> e.path("requireReply").asBoolean()?"WAIT":"HOLD";
                case "REPLY" -> "REPLY";
                case "ASR" -> "ASR";
                default -> "ACTION";
            };
        }
        if("BACKCHANNEL".equals(mode))return "ACTION";
        return "MULTI".equals(mode)?"MULTI":"OPEN";
    }

    static String params(int size){return String.join(",",Collections.nCopies(size,"?"));}
    static void validate(List<String> ids,int max){
        require(ids!=null&&!ids.isEmpty()&&ids.size()<=max&&ids.stream().allMatch(s->s!=null&&s.matches("[a-f0-9-]{36}"))
                &&new HashSet<>(ids).size()==ids.size(),"请选择有效且不重复的原始通话");
    }

    Map<String,Input> inputs(List<String> ids){
        validate(ids,320);
        var rows=db.query("""
            SELECT r.id,r.job_id,r.target_id,r.sample_id,r.status,r.caller,r.assistant,r.result,
              s.mode,s.fingerprint,s.spec,s.source, j.mode delivery,
              (SELECT COUNT(*) FROM vl_label_case c WHERE c.sample_id=s.id) label_count,
              (SELECT COUNT(*) FROM vl_label_case c JOIN vl_annotation a ON a.id=c.annotation_id
                 AND a.version=c.version AND a.kind='annotation' WHERE c.sample_id=s.id
                 AND a.payload->>'$.split' IN ('dev','evaluation','holdout')
                 AND a.payload->>'$.allowed'='false') valid_count
            FROM vl_run r JOIN vl_job j ON r.job_id=j.id JOIN vl_sample s ON r.sample_id=s.id
            WHERE j.scope='FIXED' AND r.reused_id IS NULL AND r.id IN (
            """+params(ids.size())+")",(rs,n)->{
                var spec=Json.read(rs.getString("spec"),Sample.Spec.class);
                String mode=rs.getString("mode"), result=rs.getString("result");
                var value=result==null?null:Json.read(result,Observation.class);
                boolean allowed="DIRECT".equals(rs.getString("delivery")) && Set.of("USER","BENCH").contains(rs.getString("source"))
                    && rs.getInt("valid_count")==rs.getInt("label_count")
                    && (!(spec.rule()!=null&&spec.rule().contains("\"labelEvent\""))||rs.getInt("label_count")>0);
                String id=rs.getString("id"),a=rs.getString("caller"),b=rs.getString("assistant"),fp=rs.getString("fingerprint");
                String stamp=Json.digest(Arrays.asList("recorded-1",id,fp,mode,spec.clips(),spec.rule(),a,b,result,allowed));
                return new Input(id,rs.getString("job_id"),rs.getString("target_id"),rs.getString("sample_id"),
                        fp,mode,type(mode,spec),rs.getString("status"),a,b,spec,value,allowed,stamp);
            },ids.toArray());
        var found=new LinkedHashMap<String,Input>();
        for(var row:rows)found.put(row.id(),row);
        require(found.size()==ids.size(),"原始投递不完整，请刷新原报告");
        return found;
    }

    // 只在同一读事务内复用最近的原声解码。比较列相邻时，避免再次读取同一片段。
    static final class ClipReader {
        private String previous;
        private short[] decoded;
        short[] read(AudioStore audio,String id){
            if(!id.equals(previous)){
                decoded=audio.clip(id);
                previous=id;
            }
            return decoded;
        }
    }
    AudioStore.Pair tracks(Input input){return tracks(input,new ClipReader());}
    AudioStore.Pair tracks(Input input,ClipReader reader){
        require(input.eligible(),"只分析可核验、已完成的双轨直接回放，保留其他通话的原始状态");
        var pair=audio.verifiedPair(input.caller(),input.assistant());
        require(pair.customer().length==pair.assistant().length&&pair.customer().length==input.result().durationMs()*16L,
                "原音轨长度与记录不一致");
        List<Integer> at=input.result().events().stream().filter(e->"input.clip".equals(e.type())).map(e->e.ms()).toList();
        var clips=input.spec().clips();
        require(!clips.isEmpty()&&clips.size()<=16&&at.size()==clips.size(),"投递段数与用例不符，需复听");
        var actual=pair.customer();
        int prev=0;
        for(int i=0;i<at.size();i++){
            var x=reader.read(audio,clips.get(i));
            long offset=at.get(i)*16L;
            require(offset>=prev&&offset+x.length<=actual.length,"原声片段有重叠或未投递完整");
            require(silent(actual,prev,(int)offset)&&Arrays.equals(x,0,x.length,actual,(int)offset,(int)offset+x.length),
                    "实际输入与冻结音频不一致，不能自动核对");
            prev=(int)offset+x.length;
        }
        require(silent(actual,prev,actual.length),"实际输入与冻结音频不一致，不能自动核对");
        return pair;
    }
    private static boolean silent(short[] pcm,int from,int to){
        for(int i=from;i<to;i++)if(pcm[i]!=0)return false;
        return true;
    }
}
