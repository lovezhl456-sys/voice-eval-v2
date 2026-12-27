package cn.voicelab.library;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class MaterialCatalog {
    public record Pick(List<String> ids,boolean pairs,String title,Map<String,String> replacements){}
    private final JdbcTemplate db;
    private final AudioStore audio;
    private final Library library;
    private final boolean enabled;
    public MaterialCatalog(JdbcTemplate db,AudioStore audio,Library library,@Value("${voice.benchmarks}") boolean enabled){
        this.db=db;this.audio=audio;this.library=library;this.enabled=enabled;
    }
    // 目录在离线启动时写入，服务期间只读。缓存分组统计，不缓存选题和准备状态。
    private volatile List<Map<String,Object>> categories;

    public boolean enabled(){return enabled;}

    public Object browse(String suite,String q,String family,String lang,String kind,int page,
                         String scope,String recording,String mode){
        if(!enabled)return Map.of("enabled",false,"facets",List.of(),"rows",List.of(),"total",0);
        require(page>=0 && page<100000 && q.length()<=200,"请检查页码和搜索词");
        if(categories==null)categories=db.queryForList("""
            SELECT suite,family,lang,revision,payload->>'$.cn.recording' recording,
                   COUNT(*) n,SUM(recorded) audio,SUM(COALESCE(JSON_LENGTH(payload,'$.clips'),0)) clips,
                   SUM(IF(payload->>'$.cn.review'='true',1,0)) review
            FROM vl_material GROUP BY suite,family,lang,revision,recording ORDER BY suite,family,lang,revision,recording
            """);
        var clauses=new ArrayList<String>();
        var parameters=new ArrayList<Object>();
        if(suite.equals("cn5"))clauses.add("m.suite IN ('easyturn','humdial','fdbzh','vcb','speechfc')");
        else if(!suite.isBlank()){clauses.add("m.suite=?");parameters.add(suite);}
        if(!family.isBlank()){clauses.add("m.family=?");parameters.add(family);}
        if(!lang.isBlank()){clauses.add("m.lang=?");parameters.add(lang);}
        if(!kind.isBlank()){clauses.add("m.recorded=?");parameters.add(kind.equals("audio"));}
        if(!scope.isBlank()){
            require(Set.of("candidate","review","sample").contains(scope),"中文初筛分组不正确");
            clauses.add(switch(scope){
                case "candidate" -> "m.payload->>'$.cn.review'='false'";
                case "review" -> "m.payload->>'$.cn.review'='true'";
                default -> "m.payload->>'$.cn.sample'='true'";
            });
        }
        if(!recording.isBlank()){clauses.add("m.payload->>'$.cn.recording'=?");parameters.add(recording);}
        if(!mode.isBlank()){clauses.add("m.payload->>'$.mode'=?");parameters.add(mode);}
        if(!q.isBlank()){
            clauses.add("""
                LOCATE(?,CONCAT_WS(' ',m.id,m.title,m.pair_key,m.payload->>'$.preview',
                    m.payload->>'$.source',m.payload->>'$.cn.number'))>0
                """);
            parameters.add(q.strip());
        }
        String condition=" FROM vl_material m "+(clauses.isEmpty()?"":" WHERE "+String.join(" AND ",clauses));
        Object[] args=parameters.toArray();
        var total=db.queryForObject("SELECT count(*)"+condition,Integer.class,args);
        var rows=db.queryForList("""
            SELECT m.id,m.title,m.suite,m.family,lang,pair_key pairId,recorded,m.revision,
            m.payload->>'$.cn.number' cnNumber,m.payload->>'$.cn.recording' recording,
            m.payload->>'$.cn.review' needsReview,m.payload->>'$.cn.reason' reviewReason,
            JSON_LENGTH(m.payload,'$.clips') clipCount,
            m.payload->>'$.preview' preview,m.payload->>'$.mode' mode,m.payload->>'$.rule.metric' metric,
            (SELECT min(sample_id) FROM vl_prepared p WHERE p.material_id=m.id) prepared
            """+condition+" ORDER BY m.suite,pair_key,m.id LIMIT 30 OFFSET "+(page*30),args);
        return Map.of("enabled",true,"facets",categories,"rows",rows,"total",total);
    }

    public List<JsonNode> group(String id,boolean includePair){
        require(enabled,"当前实例未启用基准库");
        var values=db.query("""
            SELECT b.payload FROM vl_material a JOIN vl_material b
            ON a.id=b.id OR (? AND a.suite=b.suite AND a.pair_key<>'' AND a.pair_key=b.pair_key)
            WHERE a.id=? ORDER BY b.id
            """,(rs,n)->Json.parse(rs.getString(1)),includePair,id);
        require(!values.isEmpty(),"找不到来源题");
        return values;
    }

    private Map<String,JsonNode> expand(Pick pick){
        require(pick.ids()!=null && !pick.ids().isEmpty() && pick.ids().size()<=100,"每次选择 1 至 100 个原题");
        var groups=new LinkedHashMap<String,JsonNode>();
        for(String id:pick.ids())for(var row:group(id,pick.pairs()))groups.put(row.path("id").asText(),row);
        return groups;
    }

    public Map<String,Object> preview(Pick pick){
        var groups=expand(pick);
        Set<String> manual=new HashSet<>(pick.ids());
        var rows=new ArrayList<Object>();
        int missing=0,clips=0;
        for(var entry:groups.entrySet()){
            String id=entry.getKey();
            boolean needs=entry.getValue().path("clips").isEmpty() &&
                    (pick.replacements()==null||!pick.replacements().containsKey(id)) &&
                    db.queryForObject("SELECT count(*) FROM vl_prepared WHERE material_id=?",Integer.class,id)==0;
            if(needs)missing++;
            clips+=entry.getValue().path("clips").size();
            rows.add(Map.of("id",id,"title",entry.getValue().path("title").asText(),
                    "added",!manual.contains(id),"missing",needs));
        }
        return Map.of("selected",manual.size(),"added",groups.size()-manual.size(),"total",groups.size(),"originalClips",clips,
                "missing",missing,"rows",rows);
    }

    @Transactional
    public Map<String,Object> prepare(Pick pick){
        var groups=expand(pick);
        var frozen=new ArrayList<Object>();
        var ids=new LinkedHashSet<String>();
        for(var entry:groups.entrySet()){
            String id=entry.getKey();
            var row=entry.getValue();
            var original=db.queryForList("""
                SELECT s.id FROM vl_sample s JOIN vl_prepared p ON s.id=p.sample_id
                WHERE p.material_id=? ORDER BY s.original_no IS NULL,s.created
                """,String.class,id);
            String override=pick.replacements()==null?null:pick.replacements().get(id);
            var sample=original.isEmpty()||override!=null?copy(row,override):library.get(original.get(0));
            db.update("INSERT IGNORE INTO vl_prepared(material_id,sample_id) VALUES(?,?)",id,sample.id());
            ids.add(sample.id());
            frozen.add(Map.of("source",id,"revision",row.path("revision").asText(),"sample",sample.id(),
                    "fingerprint",sample.fingerprint(),"pair",row.path("pair").asText()));
        }
        return Map.of("samples",ids,"entries",frozen);
    }
    private Sample copy(JsonNode row,String override){
        var clips=new ArrayList<String>();
        String mode=row.path("mode").asText();
        int duration=0;
        int after=row.path("afterMs").asInt(500);
        if(override!=null){
            var user=library.get(override);
            require(row.path("clips").isEmpty() && user.source().equals("USER"),"只允许为无录音的题绑定自有用例");
            clips.addAll(user.spec().clips());duration=user.spec().durationMs();mode=user.mode();after=user.spec().afterMs();
        }else for(var clip:row.path("clips")){
            var raw=audio.clip(clip.path("hash").asText());
            int upper=Math.min(raw.length,clip.path("end").asInt()*16);
            require(upper>=320,"音频过短，无法准备该题");
            if(row.path("rule").path("padded_tail").asBoolean())upper=trimTail(raw,upper);
            duration+=upper/16;
            clips.add(upper==raw.length?clip.path("hash").asText():audio.save(Arrays.copyOf(raw,upper)));
        }
        require(!clips.isEmpty(),"文字题需先打开详情，绑定自己的录音后再准备");
        var spec=new Sample.Spec(clips,"",row.path("instruction").asText(),after,duration,
                row.path("wire").asText("pcm"),Json.write(row.path("rule")));
        return library.save("BENCH",row.path("title").asText(),mode,spec,null,null);
    }
    private int trimTail(short[] audio,int end){
        int frames=end/800;
        if(frames==0)return end;
        int[] volume=new int[frames];
        for(int i=0;i<frames;i++)volume[i]=(int)Audio.level(Arrays.copyOfRange(audio,i*800,i*800+800));
        int[] ordered=volume.clone();
        Arrays.sort(ordered);
        double threshold=Math.max(300,ordered[(int)((frames-1)*.995)]*.04);
        int last=-1;
        for(int i=0;i<frames;i++)if(volume[i]>threshold){
            if(last>=0&&i-last>70)break;
            last=i;
        }
        return last<0?end:Math.min(end,(last+6)*800);
    }
}
