package cn.voicelab.labeling;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import cn.voicelab.library.Library;
import cn.voicelab.labeling.quality.PolicyGate;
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
    public record Import(String name,String lang,String split,String rights,boolean allowed,String assignee,List<String> samples,String quality,String scene,String speaker){}
    public record Profile(int version,String quality,String scene,String speaker){}
    public record Word(String word,int start,int end){}
    public record Segment(int startMs,int endMs,String text,String intent,String tail,String notes,String status,List<Word> words){}
    public record Edit(int version,int index,Segment item,String assignee,String action,Integer untilMs,String task,
                       Integer suggestion,String reviewBy){}
    private final JdbcTemplate db;
    private final AudioStore audio;
    private final Library library;
    private final PolicyGate gate;
    public Labels(JdbcTemplate db,AudioStore audio,Library library,PolicyGate gate){this.db=db;this.audio=audio;this.library=library;this.gate=gate;}
    private static final String REVIEWED="('timing','approved','transcribed','excluded')";

    private static final String TIMED="IFNULL(machine,0)=0 AND act IN ('REPLY','WAIT','STOP','CONTINUE') "
            +"AND (timing=1 OR (timing IS NULL AND st IN ('timing','approved')))";

    // 总览只读取最新版本的录音数。与标注列表的 total > reviewed 共用已处理状态。
    public Map<String,Object> inbox(){
        return db.queryForMap("""
            SELECT COUNT(*) total, COUNT(IF(EXISTS (
              SELECT 1 FROM JSON_TABLE(a.payload,'$.items[*]' COLUMNS(st VARCHAR(25) PATH '$.status')) j
              WHERE st IS NULL OR st NOT IN %s
            ),1,NULL)) pending
            FROM vl_annotation a JOIN (
              SELECT id,MAX(version) v FROM vl_annotation WHERE kind='annotation' GROUP BY id
            ) b ON a.id=b.id AND a.version=b.v
            """.formatted(REVIEWED));
    }
    public Map<String,Integer> work(){
        var busy=new HashSet<>(db.queryForList("SELECT annotation_id FROM vl_label_task WHERE state IN ('QUEUED','RUNNING')",String.class));
        int timing=0,convert=0,content=0,whole=0,total=0;
        for(var row:list()){
            total++;
            if(number(row,"total")>number(row,"reviewed"))whole++;
            if(!Set.of("1","true").contains(Objects.toString(row.get("usable"))))continue;
            if(number(row,"timed")==0&&number(row,"candidates")>0&&!busy.contains(row.get("id")))timing++;
            convert+=number(row,"toConvert");
            content+=number(row,"contentTodo");
        }
        return Map.of("total",total,"pending",whole,"timing",timing,"convert",convert,"content",content);
    }
    private static int number(Map<String,Object> r,String k){return ((Number)r.get(k)).intValue();}
    public List<Map<String,Object>> list(){
        return summaryRows(null);
    }
    // 普通单轮用例可以没有 JSON 规则。查询计划可先计算 JSON_EXTRACT，再按标注关系连接。
    List<Map<String,Object>> summaryRows(List<String> ids){
        if(ids!=null&&ids.isEmpty())return List.of();
        String filter=ids==null?"":" AND id IN ("+String.join(",",Collections.nCopies(ids.size(),"?"))+")";
        return db.queryForList("""
            SELECT a.id,a.title,a.version,a.created,a.payload->>'$.batch' batch,a.payload->>'$.lang' lang,
             a.payload->>'$.split' splitName,a.payload->>'$.assignee' assignee,a.payload->>'$.source' sourceId,
             JSON_LENGTH(a.payload->'$.items') total,LENGTH(a.payload->>'$.other')>0 paired,
             a.payload->>'$.durationMs' durationMs,
             (SELECT count(*) FROM vl_label_case x WHERE x.annotation_id=a.id) caseCount,
             stats.reviewed,stats.complete,stats.suspect,stats.leads,stats.cues,stats.differences,
             stats.candidates,stats.timed,stats.worded,stats.toConvert,
             (SELECT COUNT(*) FROM vl_label_case lc JOIN vl_sample sc ON sc.id=lc.sample_id
                WHERE lc.annotation_id=a.id AND lc.version=a.version
                AND (JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(sc.spec->>'$.rule'),sc.spec->>'$.rule',NULL),'$.labelEvent.action'))='REPLY'
                  OR JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(sc.spec->>'$.rule'),sc.spec->>'$.rule',NULL),'$.labelEvent.requireReply'))='true')
                AND NOT EXISTS(SELECT 1 FROM vl_semantic_case ok WHERE ok.sample_id=lc.sample_id
                  AND ok.annotation_id=lc.annotation_id AND ok.version=lc.version AND ok.position_no=lc.position_no
                  AND ok.rubric_revision IS NOT NULL)) contentTodo,
             (SELECT COUNT(DISTINCT st.source_key) FROM vl_semantic_task st WHERE st.annotation_id=a.id
               AND st.version=a.version AND st.state='DONE') semanticDrafts,
             (a.payload->>'$.split' IN ('dev','holdout','evaluation') AND a.payload->>'$.allowed'='false') usable,
             (SELECT COUNT(*) FROM vl_label_case c WHERE c.annotation_id=a.id AND c.version=a.version) currentCases,
             IF(a.payload->>'$.split' IN ('dev','holdout','evaluation') AND a.payload->>'$.allowed'<>'true',
                stats.ready,0) confirmed
            FROM vl_annotation a JOIN (SELECT id,MAX(version) v FROM vl_annotation WHERE kind='annotation'%1$s GROUP BY id) b
            ON a.id=b.id AND a.version=b.v
            JOIN LATERAL (
              SELECT COUNT(IF(st IN %2$s,1,NULL)) reviewed,
                COUNT(IF(st='pending' AND machine=1,1,NULL)) candidates,
                COUNT(IF(%3$s,1,NULL)) timed,
                COUNT(IF(IFNULL(machine,0)=0 AND (wording=1 OR (wording IS NULL AND st IN ('transcribed','approved') AND hasText<>'')),1,NULL)) worded,
                COUNT(IF(%3$s AND NOT EXISTS(
                  SELECT 1 FROM vl_label_case c JOIN vl_sample s ON s.id=c.sample_id
                  WHERE c.annotation_id=a.id AND c.version=a.version AND c.position_no=e.idx-1
                    AND JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(s.spec->>'$.rule'),s.spec->>'$.rule',NULL),'$.labelEvent.action'))=act
                ),1,NULL)) toConvert,
                COUNT(IF(st='approved' OR completed=1,1,NULL)) complete,
                COUNT(IF(st NOT IN %2$s AND risk=1,1,NULL)) suspect,
                COUNT(IF(st='pending' AND leadHint=1,1,NULL)) leads,
                COUNT(IF(st='pending' AND cue=1,1,NULL)) cues,
                COUNT(IF(st NOT IN ('approved','transcribed','excluded') AND IFNULL(wording,0)=0 AND alternate=1,1,NULL)) differences,
                COUNT(IF(IFNULL(machine,0)=0 AND (timing=1 OR wording=1
                  OR (timing IS NULL AND st IN ('approved','timing') AND act IN ('REPLY','WAIT','STOP','CONTINUE'))
                  OR (wording IS NULL AND st IN ('approved','transcribed') AND hasText<>'')),1,NULL)) ready
              FROM JSON_TABLE(a.payload,'$.items[*]' COLUMNS(
                idx FOR ORDINALITY,st VARCHAR(25) PATH '$.status', completed INT PATH '$.reviews.complete',
                machine INT PATH '$.machine', timing INT PATH '$.reviews.timing', wording INT PATH '$.reviews.text',
                act VARCHAR(24) PATH '$.action',hasText VARCHAR(4000) PATH '$.text',
                risk INT EXISTS PATH '$.risks[0]', leadHint INT EXISTS PATH '$.leadMs', cue INT EXISTS PATH '$.cue',
                alternate INT EXISTS PATH '$.alternative'
              )) e
            ) stats ON TRUE ORDER BY a.created DESC,a.title,a.id
            """.formatted(filter,REVIEWED,TIMED),ids==null?new Object[0]:ids.toArray());
    }
    public Object read(String id,int version){
        ObjectNode payload=get(id,version,false);
        return Map.of("data",payload,"versions",db.queryForList("SELECT version,created FROM vl_annotation WHERE id=? ORDER BY version DESC",id));
    }
    ObjectNode get(String id,int version,boolean lock){
        if(lock)LabelVersions.anchor(db,id);
        var list=db.queryForList("SELECT version,payload FROM vl_annotation WHERE kind='annotation' AND id=? AND (?=0 OR version=?) ORDER BY version DESC LIMIT 1"+
                (lock?" FOR UPDATE":""),id,version,version);
        if(list.isEmpty())throw new Problem(404,"未找到标注版本");
        var row=list.get(0);
        var payload=(ObjectNode)Json.parse(row.get("payload").toString());
        payload.put("version",((Number)row.get("version")).intValue());
        return payload;
    }
    void append(ObjectNode r,int version){
        gate.superseded(r.path("id").asText(),version);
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
                ids.add(createTrack(request,s.title(),s.id(),clip,"",audio.clip(clip).length/16,"sample"));
            }
        }
        return Map.of("ids",ids);
    }
    void trainingRights(String clip){
        if(clip.isEmpty())return;
        require(db.queryForObject("""
           SELECT COUNT(*) FROM vl_annotation WHERE (payload->>'$.track'=? OR payload->>'$.other'=?)
           AND (payload->>'$.allowed'<>'true' OR payload->>'$.split'<>'train')
           """,Integer.class,clip,clip)==0,"已限制用途的音轨不能重新标为可训练");
        require(db.queryForObject("""
           SELECT COUNT(*) FROM vl_sample s WHERE JSON_CONTAINS(s.spec->'$.clips',JSON_QUOTE(?))
           AND (s.source='BENCH' OR EXISTS(SELECT 1 FROM vl_family_member f WHERE f.sample_id=s.id)
           OR EXISTS(SELECT 1 FROM vl_label_case c WHERE c.sample_id=s.id))
           """,Integer.class,clip)==0,"已登记的评测材料不能作为训练录音");
    }
    String createTrack(Import r,String title,String source,String track,String other,int duration,String sourceType){
        return createTrack(r,title,source,track,other,duration,sourceType,null);
    }
    String createTrack(Import r,String title,String source,String track,String other,int duration,String sourceType,ObjectNode focus){
        require(List.of("train","evaluation","dev","holdout").contains(r.split()),"请核对标注用途");
        require(!r.allowed()||r.split().equals("train"),"仅训练组可以开启训练导出");
        if(r.allowed()){trainingRights(track);trainingRights(other);}
        String id=UUID.randomUUID().toString();
        var d=Json.MAPPER.createObjectNode();
        d.put("id",id).put("batch",Problem.label(r.name(),110,"批次名")).put("title",Problem.label(title,180,"录音名称"))
         .put("lang",Problem.label(r.lang(),30,"语言")).put("source",source).put("split",r.split())
         .put("rights",Problem.label(r.rights(),250,"授权说明")).put("allowed",r.allowed())
         .put("track",track).put("other",other).put("assignee",Problem.label(r.assignee(),60,"负责人"))
         .put("durationMs",duration).put("sourceType",sourceType);
        if(focus!=null)d.set("material".equals(sourceType)?"sourceMaterial":"sourceCall",focus);
        ReviewScope.profile(d,r.quality(),r.scene(),r.speaker());
        d.putArray("items");append(d,1);
        return id;
    }
    @Transactional
    public Object profile(String id,Profile r){
        var doc=get(id,0,true);
        if(doc.path("version").asInt()!=r.version())throw new Problem(409,"标注已更新，请重新核对");
        require(r.quality()!=null&&!r.quality().isBlank()&&!"unknown".equals(r.quality()),"请填写实际录音条件");
        ReviewScope.profile(doc,r.quality(),r.scene(),r.speaker());
        append(doc,r.version()+1);
        return Map.of("version",r.version()+1);
    }
    public static void validate(Segment v,int duration){
        require(v.startMs()>=0 && v.startMs()<v.endMs() && v.endMs()<=duration,"片段时间超出音轨");
        require(Set.of("turn","backchannel","noise","unknown").contains(v.intent()) &&
                Set.of("hold","complete","unknown","none").contains(v.tail()),"请核对话轮与句尾标签");
        require(v.text()!=null&&v.text().length()<=4000&&v.notes()!=null&&v.notes().length()<=1200,"标注文本过长");
        require(Set.of("pending","listened","deferred","approved","timing","transcribed","excluded").contains(v.status()),"请选择审核状态");
        if(v.status().equals("transcribed"))require(!v.text().isBlank(),"请先补齐原话再确认转写");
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
    static String normal(String text){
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
            var previous=index==items.size()?null:(ObjectNode)items.get(index);
            ObjectNode value=LabelReview.apply(db,d,request,previous);
            if(previous==null)items.add(value);else items.set(index,value);
        }else require(request.assignee()!=null,"没有提交标注或分配变更");
        append(d,request.version()+1);
        return Map.of("version",request.version()+1);
    }
    @Transactional
    public byte[] export(String id,int version)throws IOException{
        var d=get(id,0,true);
        if(version!=d.path("version").asInt())throw new Problem(409,"只允许导出当前审核版本，请刷新标注");
        require(d.path("allowed").asBoolean() && "train".equals(d.path("split").asText()),"该来源仅供评测，禁止训练导出");
        trainingRights(d.path("track").asText());trainingRights(d.path("other").asText());
        gate.checkExport(id);
        var clips=new ArrayList<Segment>();
        for(int pos=0;pos<d.path("items").size();pos++){
            var item=d.path("items").get(pos);
            if(!ReviewScope.has(item,"complete"))continue;
            ReviewScope.clearForUse(db,id,version,pos,"TRAIN");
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
