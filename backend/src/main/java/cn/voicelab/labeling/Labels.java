package cn.voicelab.labeling;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import cn.voicelab.library.Library;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.zip.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class Labels {
    public record Import(String name,String lang,String split,String rights,boolean allowed,String assignee,List<String> samples){}
    public record Word(String word,int start,int end){}
    public record Segment(int startMs,int endMs,String text,String intent,String tail,String notes,String status,List<Word> words){}
    public record Edit(int version,int index,Segment item,String assignee){}
    private final JdbcTemplate db;
    private final AudioStore audio;
    private final Library library;
    public Labels(JdbcTemplate db,AudioStore audio,Library library){this.db=db;this.audio=audio;this.library=library;}
    public Object list(){
        return db.queryForList("""
            SELECT a.id,a.title,a.version,a.created,a.payload->>'$.batch' batch,a.payload->>'$.lang' lang,
             a.payload->>'$.split' splitName,a.payload->>'$.assignee' assignee,a.payload->>'$.source' sourceId,
             JSON_LENGTH(a.payload->'$.items') total,
             (SELECT COUNT(*) FROM JSON_TABLE(a.payload,'$.items[*]' COLUMNS(st VARCHAR(25) PATH '$.status')) e
                WHERE st='approved') complete
            FROM vl_annotation a JOIN (SELECT id,MAX(version) v FROM vl_annotation WHERE kind='annotation' GROUP BY id) b
            ON a.id=b.id AND a.version=b.v ORDER BY a.created DESC,a.title
            """);
    }
    public Object read(String id,int version){
        ObjectNode payload=get(id,version,false);
        return Map.of("data",payload,"versions",db.queryForList("SELECT version,created FROM vl_annotation WHERE id=? ORDER BY version DESC",id));
    }
    private ObjectNode get(String id,int version,boolean lock){
        var list=db.queryForList("SELECT version,payload FROM vl_annotation WHERE kind='annotation' AND id=? AND (?=0 OR version=?) ORDER BY version DESC LIMIT 1"+
                (lock?" FOR UPDATE":""),id,version,version);
        if(list.isEmpty())throw new Problem(404,"未找到标注版本");
        var row=list.get(0);
        var payload=(ObjectNode)Json.parse(row.get("payload").toString());
        payload.put("version",((Number)row.get("version")).intValue());
        return payload;
    }
    private void append(ObjectNode r,int version){
        db.update("INSERT INTO vl_annotation(id,kind,title,version,payload) VALUES(?,'annotation',?,?,?)",
            r.path("id").asText(),r.path("title").asText(),version,Json.write(r));
    }
    @Transactional
    public Object create(Import request){
        require(request.samples()!=null&&!request.samples().isEmpty()&&request.samples().size()<=100,"请选择 1 至 100 条自有录音");
        require(List.of("train","evaluation","dev","holdout").contains(request.split()),"请选择有效划分");
        require(!request.allowed()||request.split().equals("train"),"仅训练组可以开启训练导出");
        var ids=new ArrayList<String>();
        for(var key:new LinkedHashSet<>(request.samples())){
            var s=library.get(key);
            require(s.source().equals("USER"),"标注只接受有权使用的自有录音");
            for(var clip:s.spec().clips()){
                if(request.allowed()){
                    require(db.queryForObject("""
                     SELECT COUNT(*) FROM vl_annotation WHERE (payload->>'$.track'=? OR payload->>'$.other'=?)
                     AND payload->>'$.allowed'<>'true'
                     """,Integer.class,clip,clip)==0,"已限制用途的音轨不能重新标为可训练");
                    require(db.queryForObject("""
                     SELECT COUNT(*) FROM vl_family_member f JOIN vl_holdout h ON h.family=f.family
                     JOIN vl_sample s ON f.sample_id=s.id WHERE JSON_CONTAINS(s.spec->'$.clips',JSON_QUOTE(?))
                     """,Integer.class,clip)==0,"已登记的评测同源组不能作为训练录音");
                }
                var d=Json.MAPPER.createObjectNode();
                var id=UUID.randomUUID().toString();ids.add(id);
                d.put("id",id).put("batch",Problem.label(request.name(),110,"批次名")).put("title",s.title())
                 .put("lang",Problem.label(request.lang(),30,"语言")).put("source",s.id()).put("split",request.split())
                 .put("rights",Problem.label(request.rights(),250,"授权说明")).put("allowed",request.allowed())
                 .put("track",clip).put("other","").put("assignee",Problem.label(request.assignee(),60,"负责人"))
                 .put("durationMs",audio.clip(clip).length/16);
                d.putArray("items");append(d,1);
            }
        }
        return Map.of("ids",ids);
    }
    public static void validate(Segment v,int duration){
        require(v.startMs()>=0 && v.startMs()<v.endMs() && v.endMs()<=duration,"片段时间超出音轨");
        require(Set.of("turn","backchannel","noise","unknown").contains(v.intent()) &&
                Set.of("hold","complete","unknown","none").contains(v.tail()),"请核对话轮与句尾标签");
        require(v.text()!=null&&v.text().length()<=4000&&v.notes()!=null&&v.notes().length()<=1200,"标注文本过长");
        require(Set.of("pending","listened","deferred","approved").contains(v.status()),"请选择审核状态");
        require(v.words()!=null&&v.words().size()<=600,"逐词记录过多");
        int last=v.startMs();
        for(Word w:v.words()){
            require(w.start()>=last&&w.start()<w.end()&&w.end()<=v.endMs(),"词时间须有序、不重叠且在片段内");
            Problem.label(w.word(),180,"词");last=w.end();
        }
        if(v.status().equals("approved")){
            require(!v.intent().equals("unknown")&&!v.tail().equals("unknown"),"待定标签不能通过审核");
            if(!v.intent().equals("noise")){
                require(!v.words().isEmpty()&&!v.text().isBlank(),"审核前请补齐转写和逐词时间");
                String joined=String.join("",v.words().stream().map(Word::word).toList());
                require(normal(joined).equals(normal(v.text())),"逐词内容与片段转写不一致");
            }
        }
    }
    private static String normal(String text){
        return java.text.Normalizer.normalize(text,java.text.Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]","");
    }
    @Transactional
    public Object edit(String id,Edit request){
        var d=get(id,0,true);
        if(request.version()!=d.path("version").asInt())throw new Problem(409,"标注已有新版本，请刷新核对");
        if(request.assignee()!=null)d.put("assignee",Problem.label(request.assignee(),60,"负责人"));
        if(request.item()!=null){
            var items=(ArrayNode)d.path("items");
            int index=request.index();
            require(index>=0&&index<=items.size(),"片段编号不合法");
            validate(request.item(),d.path("durationMs").asInt());
            ObjectNode value=Json.MAPPER.valueToTree(request.item());
            if(index==items.size())items.add(value);
            else{
                var original=(ObjectNode)items.get(index);
                original.setAll(value);
            }
        }else require(request.assignee()!=null,"没有提交标注或分配变更");
        append(d,request.version()+1);
        return Map.of("version",request.version()+1);
    }
    public byte[] export(String id,int version)throws IOException{
        var d=get(id,version,false);
        require(d.path("allowed").asBoolean() && "train".equals(d.path("split").asText()),"该来源仅供评测，禁止训练导出");
        var clips=new ArrayList<Segment>();
        for(var item:d.path("items"))if(item.path("status").asText().equals("approved")){
            var v=new Segment(item.path("startMs").asInt(),item.path("endMs").asInt(),item.path("text").asText(),
                    item.path("intent").asText(),item.path("tail").asText(),"","approved",
                    Arrays.stream(Json.read(Json.write(item.path("words")),Word[].class)).toList());
            validate(v,d.path("durationMs").asInt());clips.add(v);
        }
        require(!clips.isEmpty(),"本版本没有通过审核的片段");
        require(clips.stream().mapToLong(s->s.endMs()-s.startMs()).sum()<=1200000,"导出片段合计超过 20 分钟，请拆分批次");
        var storage=new ByteArrayOutputStream();
        byte[] track=audio.file(d.path("track").asText());
        short[] pcm=Audio.annotationTrack(track);
        var metadata=new StringBuilder();
        try(var zip=new ZipOutputStream(storage)){
            int k=0;
            for(var v:clips){
                String file="clip-"+(++k)+".wav";
                require(v.endMs()*16L<=pcm.length,"时间超过原始音轨");
                byte[] speech=Audio.wav(Arrays.copyOfRange(pcm,v.startMs()*16,v.endMs()*16));
                zip.putNextEntry(new ZipEntry(file));zip.write(speech);zip.closeEntry();
                metadata.append(Json.write(Map.of("source",Json.hash(track),"version",d.path("version").asInt(),
                        "annotation",id,"file",file,"sha256",Json.hash(speech),"language",d.path("lang").asText(),
                        "split","train","timebase","original_ms","segment",v))).append('\n');
            }
            zip.putNextEntry(new ZipEntry("manifest.ndjson"));
            zip.write(metadata.toString().getBytes(StandardCharsets.UTF_8));zip.closeEntry();
        }
        return storage.toByteArray();
    }
}
