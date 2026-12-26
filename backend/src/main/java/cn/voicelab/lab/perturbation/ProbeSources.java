package cn.voicelab.lab.perturbation;

import cn.voicelab.audio.Audio;
import cn.voicelab.audio.AudioStore;
import cn.voicelab.common.Json;
import cn.voicelab.library.Sample;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.lab.perturbation.Probe.*;

/** 本试点只读完整的自有单轮上传或唯一授权的客户选区，不接受外部路径及客户端音轨键。 */
@Component
final class ProbeSources {
    private final JdbcTemplate db;
    private final AudioStore audio;
    ProbeSources(JdbcTemplate db,AudioStore audio){this.db=db;this.audio=audio;}

    record Selection(String original,int start,int end){}
    record Candidate(Source source,String track,String group,Selection selection){}
    record Group(Candidate primary,List<String> aliases){}

    private static Map<String,Candidate> examples(){
        var result=new LinkedHashMap<String,Candidate>();
        for(var source:Examples.SOURCES)result.put(source.id(),new Candidate(source,"",source.id(),null));
        return result;
    }

    List<Source> list(){
        return available().values().stream().map(Candidate::source).toList();
    }

    List<Group> resolve(Input input){
        var demos=examples();
        if(demos.keySet().containsAll(input.samples()))return group(input,demos);
        require(input.authorized(),"请先确认本机原声的试听与受扰试验授权");
        return group(input,available());
    }

    // 同一音轨的不同题名和同源组只测首条。被合并项同时留在清单，便于复核。
    static List<Group> group(Input input,Map<String,Candidate> catalog){
        var sources=new LinkedHashMap<String,Group>();
        int duration=0;
        for(String id:input.samples()){
            var candidate=catalog.get(id);
            require(candidate!=null,"录音不在可用清单，或已转为标注、训练及留出用途");
            require(candidate.source().demo()||input.authorized(),"原声需要单独授权");
            var existing=sources.get(candidate.group());
            if(existing!=null){
                existing.aliases().add(id);
                continue;
            }
            duration+=candidate.source().durationMs();
            require(duration<=120000,"去重后的原声总时长不能超过 120 秒");
            sources.put(candidate.group(),new Group(candidate,new ArrayList<>()));
        }
        return List.copyOf(sources.values());
    }

    short[] read(Candidate candidate){
        Source source=candidate.source();
        if(source.demo())return Examples.generate(source);
        byte[] bytes=audio.file(candidate.track());
        require(Json.hash(bytes).equals(candidate.track()),"录音内容与清单不一致，请重新选择");
        short[] pcm=Audio.decode(bytes);
        require(pcm.length<=30*Audio.RATE&&pcm.length/16==source.durationMs()&&Audio.level(pcm)>8
                &&Arrays.equals(bytes,Audio.wav(pcm)),"仅支持 30 秒内、完整且有效的本机单声道原声");
        var selection=candidate.selection();
        if(selection!=null){
            byte[] raw=audio.file(selection.original());
            require(Json.hash(raw).equals(selection.original()),"原始客户轨已变化，请重新核对");
            short[] original=Audio.annotationTrack(raw);
            int start=selection.start()*16,end=selection.end()*16;
            require(end<=original.length&&Arrays.equals(original,start,end,pcm,0,pcm.length),
                    "选区与原始客户声道不一致");
        }
        return pcm;
    }

    private Map<String,Candidate> available(){
        var restrictions=SourcePolicy.read(db);
        var result=examples();
        db.query("""
            SELECT s.id,s.title,s.fingerprint,s.spec,a.duration_ms,
                   c.start_ms,c.end_ms,labels.payload->>'$.track',f.family,
                   (SELECT COUNT(*) FROM vl_label_case links WHERE links.sample_id=s.id) refs
            FROM vl_sample s JOIN vl_audio a ON a.id=s.spec->>'$.clips[0]'
            LEFT JOIN vl_label_case c ON c.sample_id=s.id
            LEFT JOIN vl_family_member f ON f.sample_id=s.id
            LEFT JOIN vl_annotation labels ON labels.id=c.annotation_id AND labels.version=c.version
                    AND labels.kind='annotation'
            WHERE s.source='USER' AND s.mode='SINGLE' AND s.original_no IS NULL
              AND JSON_LENGTH(s.spec->'$.clips')=1
              AND a.duration_ms BETWEEN 20 AND 30000 AND OCTET_LENGTH(a.wav)<=960044
            ORDER BY s.created DESC,s.id
            """,rs->{
                var spec=Json.read(rs.getString(4),Sample.Spec.class);
                String track=spec.clips().getFirst(),id=rs.getString(1);
                int refs=rs.getInt(10);
                String group=restrictions.group(track,refs>0);
                if(group==null||!isUpload(id,rs.getString(3),spec,rs.getInt(5)))return;
                Selection selection=null;
                if(refs>0){
                    if(refs!=1||rs.getString(9)==null||rs.getString(8)==null)return;
                    selection=new Selection(rs.getString(8),rs.getInt(6),rs.getInt(7));
                    if(!verifiedWindow(selection,spec))return;
                }else if(!"".equals(spec.rule()))return;
                var source=new Source(id,rs.getString(2),spec.durationMs(),false);
                result.put(id,new Candidate(source,track,group,selection));
            });
        return result;
    }

    static boolean isUpload(String id,String fingerprint,Sample.Spec spec,int duration){
        return id.matches("[a-f0-9-]{36}")&&spec.clips().size()==1&&spec.clips().getFirst().matches("[a-f0-9]{64}")
                &&"pcm".equals(spec.wire())&&spec.afterMs()==0
                &&spec.durationMs()==duration&&duration>=20&&duration<=30000
                &&Json.digest(List.of("USER","SINGLE",spec)).equals(fingerprint);
    }

    static boolean verifiedWindow(Selection selection,Sample.Spec spec){
        if(selection.start()<0||selection.end()>1500000||selection.end()-selection.start()!=spec.durationMs()
                ||!selection.original().matches("[a-f0-9]{64}")||spec.rule()==null||spec.rule().isBlank())return false;
        var event=Json.parse(spec.rule()).path("labelEvent");
        return event.path("v").asInt()==1&&Set.of("WAIT","REPLY").contains(event.path("action").asText())
                &&event.path("start").asInt(-1)>=0&&event.path("end").asInt(-1)>=event.path("start").asInt()
                &&event.path("end").asInt()<=spec.durationMs();
    }
}
