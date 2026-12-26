package cn.voicelab.lab.perturbation;

import java.text.Normalizer;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

/** 将限制沿客户轨、同源组、题目和标注的各版本传播。只有明确可评测的单一客户选区可放行。 */
final class SourcePolicy {
    private final Map<String,Set<String>> links=new HashMap<>();
    private final Set<String> denied=new HashSet<>(),annotated=new HashSet<>();
    private final Map<String,String> groups=new HashMap<>();

    static SourcePolicy read(JdbcTemplate db){
        SourcePolicy policy=new SourcePolicy();
        db.query("""
            SELECT DISTINCT id,payload->>'$.track',payload->>'$.other',payload->>'$.source',
                   payload->>'$.speaker',payload->>'$.split',payload->>'$.allowed',
                   LENGTH(TRIM(payload->>'$.rights'))>0,payload->>'$.sourceType'
            FROM vl_annotation WHERE kind='annotation'
            """,rs->{
                policy.annotation(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),
                        rs.getString(5),rs.getString(6),rs.getString(7),rs.getBoolean(8),rs.getString(9));
            });
        db.query("""
            SELECT c.clip,s.id,s.source,f.family,h.split_name,h.used_job,lc.annotation_id
            FROM vl_sample s JOIN JSON_TABLE(s.spec,'$.clips[*]' COLUMNS(clip VARCHAR(80) PATH '$')) c
            LEFT JOIN vl_family_member f ON f.sample_id=s.id
            LEFT JOIN vl_holdout h ON h.family=f.family
            LEFT JOIN vl_label_case lc ON lc.sample_id=s.id
            """,rs->{
                policy.member(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4),
                        rs.getString(5),rs.getString(6)!=null,rs.getString(7));
            });
        policy.finish();
        return policy;
    }

    private void link(String from,String to){
        links.computeIfAbsent(from,k->new HashSet<>()).add(to);
        links.computeIfAbsent(to,k->new HashSet<>()).add(from);
    }

    void annotation(String id,String track,String other,String source,String speaker,
                    String split,String allowed,boolean rights,String type){
        String a="annotation:"+id;
        if(!"evaluation".equals(split)||!"false".equals(allowed)||!rights||
                !Set.of("upload","sample","material","call").contains(Objects.toString(type,"")))denied.add(a);
        if(track==null||!track.matches("[0-9a-f]{64}"))denied.add(a);
        else {link(a,"track:"+track);annotated.add(track);}
        if(other!=null&&!other.isBlank()){link(a,"track:"+other);annotated.add(other);}
        if(source!=null&&!source.isBlank())link(a,"sample:"+source);
        if(speaker!=null&&!speaker.isBlank()){
            String name=Normalizer.normalize(speaker,Normalizer.Form.NFKC).strip().toLowerCase(Locale.ROOT);
            link(a,"speaker:"+name);
        }
    }

    void member(String track,String id,String source,String family,String split,boolean used,String annotation){
        String sample="sample:"+id;
        link(sample,"track:"+track);
        if(!"USER".equals(source))annotated.add(track);
        if(used)denied.add(sample);
        if(annotation!=null)link(sample,"annotation:"+annotation);
        if(family!=null){
            link(sample,"family:"+family);
            if(!"REGRESSION".equals(split)&&!"DEVELOP".equals(split))denied.add(sample);
        }
    }

    void finish(){
        // 先排除所有与限制来源相交的节点。说话人信息仅用于限制，不能把不同录音合成一条。
        var queue=new ArrayDeque<>(denied);
        while(!queue.isEmpty()){
            String key=queue.remove();
            for(String next:links.getOrDefault(key,Set.of()))if(denied.add(next))queue.add(next);
        }
        for(String key:links.keySet()){
            if(!key.startsWith("track:")||groups.containsKey(key)||denied.contains(key))continue;
            var component=new TreeSet<String>();
            queue.add(key);
            while(!queue.isEmpty()){
                String next=queue.remove();
                if(next.startsWith("speaker:")||!component.add(next))continue;
                queue.addAll(links.getOrDefault(next,Set.of()));
            }
            String group=component.first();
            for(String node:component)groups.put(node,group);
        }
    }

    String group(String track,boolean labeled){
        if(!labeled&&annotated.contains(track))return null;
        return groups.get("track:"+track);
    }
}
