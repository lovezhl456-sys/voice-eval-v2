package cn.voicelab.labeling;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import cn.voicelab.library.MaterialCatalog;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import static cn.voicelab.common.Problem.require;

// 只使用原题的输入声道。题干、参考转写、任务指令、配对题及替代录音均不进入标注。
@Service
public class MaterialLabels {
    public record Import(List<String> ids,String signature,String name,String assignee,String engine,String requestId){}
    public record Clip(String id,String revision,String suite,String language,String number,String recording,int index,
                       String hash,int duration){}
    public record Item(Clip clip,String existing,String reason){}
    public record Preview(List<Item> rows,int count,String signature){}
    public record Voice(String id,String number,String suite,String family,String track,int duration){}
    public record Pool(Map<String,Integer> counts,List<Voice> choices){}
    private final JdbcTemplate db;
    private final MaterialCatalog catalog;
    private final Labels labels;
    private final AudioStore audio;
    private final LabelTasks tasks;

    public MaterialLabels(JdbcTemplate db,MaterialCatalog catalog,Labels labels,AudioStore audio,LabelTasks tasks){
        this.db=db;this.catalog=catalog;this.labels=labels;this.audio=audio;this.tasks=tasks;
    }
    // 选题只取元数据。避免提前向标注页透露原话或参考动作，建档时仍走原有预览和权限校验。
    public Pool voices(String seed){
        require(catalog.enabled(),"当前实例未启用公开基准");
        require(seed!=null&&seed.matches("[A-Za-z0-9-]{8,80}"),"请刷新原声选项");
        var known=new HashSet<String>();
        db.query("""
                SELECT payload->>'$.track',payload->>'$.other'
                FROM vl_annotation WHERE kind='annotation' AND version=1
                """,rs->{known.add(rs.getString(1));known.add(rs.getString(2));});
        var voices=db.query("""
                SELECT id,payload->>'$.cn.number',suite,family,payload->>'$.clips[0].hash',payload->>'$.clips[0].ms'
                FROM vl_material
                WHERE recorded=1 AND lang='zh' AND JSON_LENGTH(payload,'$.clips')=1 AND payload->>'$.cn.review'='false'
                  AND ((suite='easyturn' AND family IN ('complete','incomplete') AND payload->>'$.cn.recording'='真人')
                    OR (suite='humdial' AND family IN ('pause','wait','shift','backchannel') AND payload->>'$.cn.recording'='真人场景'))
                ORDER BY SHA2(CONCAT(?,id),256),id
                """,(rs,n)->new Voice(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),
                        rs.getString(5),rs.getInt(6)),seed);
        return choose(voices,known);
    }
    static Pool choose(List<Voice> voices,Set<String> recorded){
        var seen=new HashSet<>(recorded);
        var counts=new TreeMap<String,Integer>();
        var choices=new ArrayList<Voice>();
        for(var v:voices){
            if(v.number()==null||v.number().isBlank()||v.duration()<20||v.duration()>120000||v.track()==null
                    ||!v.track().matches("[a-f0-9]{64}")||!seen.add(v.track()))continue;
            if(counts.merge(v.family(),1,Integer::sum)<=16)choices.add(v);
        }
        return new Pool(counts,choices);
    }
    private List<Clip> clips(List<String> ids){
        require(ids!=null&&!ids.isEmpty()&&ids.size()<=100&&ids.stream().noneMatch(Objects::isNull)
                &&ids.size()==new HashSet<>(ids).size(),"请选择 1 至 100 个不同原题");
        var clips=new ArrayList<Clip>();
        for(var id:ids){
            var row=catalog.group(id,false).getFirst();
            var cn=row.path("cn");
            var parts=row.path("clips");
            for(int i=0;i<Math.max(1,parts.size());i++){
                var part=parts.path(i);
                clips.add(new Clip(id,row.path("revision").asText(),row.path("suite").asText(),row.path("language").asText(),
                        cn.path("number").asText(id),cn.path("recording").asText("未标明录制方式"),
                        i,part.path("hash").asText(),part.path("ms").asInt()));
            }
        }
        require(clips.size()<=200,"本次超过 200 段输入，请分批选择");
        return clips;
    }

    private Preview inspect(List<Clip> clips,boolean save){
        var hashes=clips.stream().map(Clip::hash).filter(h->!h.isBlank()).distinct().sorted().toList();
        var existing=new HashMap<String,String>();
        var restricted=new HashSet<String>();
        if(!hashes.isEmpty()){
            String marks=String.join(",",Collections.nCopies(hashes.size(),"?"));
            // 在保存前顺序锁定已有原声。重复点击同一批或响应丢失后再提交都只会建一次档。
            if(save){
                var found=db.queryForList("SELECT id FROM vl_audio WHERE id IN ("+marks+") ORDER BY id FOR UPDATE",
                        String.class,hashes.toArray());
                require(found.size()==hashes.size(),"原声音频不完整，请核对材料库");
            }
            var args=new ArrayList<>(hashes);args.addAll(hashes);
            String query="""
                SELECT id,payload->>'$.track' main,payload->>'$.other' peer,payload->>'$.split' purpose
                FROM vl_annotation WHERE kind='annotation' AND version=1 AND
                (payload->>'$.track' IN (%s) OR payload->>'$.other' IN (%s)) ORDER BY created DESC,id
                """.formatted(marks,marks);
            db.query(query,r->{
                    String main=r.getString("main");
                    if(!"evaluation".equals(r.getString("purpose"))){
                        restricted.add(main);restricted.add(r.getString("peer"));
                    }else existing.putIfAbsent(main,r.getString("id"));
            },args.toArray());
        }
        var seen=new HashSet<String>();
        var result=new ArrayList<Item>();
        int count=0;
        for(var clip:clips){
            String h=clip.hash(),prior=existing.getOrDefault(h,""),reason="";
            if(h.isBlank())reason="没有原声，不带入替代录音";
            else if(!seen.add(h))reason="本次选择已有相同原声";
            else if(restricted.contains(h)){prior="";reason="同轨已划为其他用途，请核对原分组";}
            else if(!prior.isEmpty())reason="已建档，保留原标注";
            else if(!clip.language().matches("[a-zA-Z-]{2,15}"))reason="语种不明确，请核对原题";
            else count++;
            result.add(new Item(clip,prior,reason));
        }
        return new Preview(result,count,Json.digest(clips));
    }
    public Preview preview(List<String> ids){return inspect(clips(ids),false);}

    @Transactional(isolation=Isolation.READ_COMMITTED)
    public Object create(Import input){
        require(input!=null&&Set.of("manual","local","basic").contains(Objects.toString(input.engine(),"")),"请选择处理方式");
        var current=inspect(clips(input.ids()),true);
        if(!current.signature().equals(input.signature()))throw new Problem(409,"原题或音轨已变，请重新预览");
        var created=new ArrayList<LabelTasks.Entry>();
        var prior=new LinkedHashSet<String>();
        for(var row:current.rows()){
            if(!row.existing().isBlank())prior.add(row.existing());
            if(!row.reason().isEmpty())continue;
            var c=row.clip();
            byte[] wav=audio.file(c.hash());
            require(Json.hash(wav).equals(c.hash()),"原声音轨摘要不一致，未建立标注");
            int duration=Audio.labelInput(wav).length/16;
            String name=c.suite()+" · "+c.number()+(c.index()>0?" · 第 "+(c.index()+1)+" 段":"");
            var cfg=new Labels.Import(input.name(),c.language(),"evaluation","公开基准 · "+c.recording()+" · 仅供评测，禁止训练导出",
                    false,input.assignee(),List.of(),null,null,null);
            ObjectNode origin=Json.MAPPER.valueToTree(c);
            String id=labels.createTrack(cfg,name,"material:"+c.id(),c.hash(),"",duration,"material",origin);
            created.add(new LabelTasks.Entry(id,1));
        }
        require(!created.isEmpty()||!prior.isEmpty(),"没有可用于标注的原声");
        if(!created.isEmpty()&&!"manual".equals(input.engine()))
            tasks.start(new LabelTasks.Submit(input.requestId(),input.engine(),created));
        return Map.of("ids",created.stream().map(LabelTasks.Entry::id).toList(),"existing",prior);
    }
}
