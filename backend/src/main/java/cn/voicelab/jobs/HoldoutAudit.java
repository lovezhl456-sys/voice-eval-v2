package cn.voicelab.jobs;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** 只描述本库可核对的留出录音组，不以通数代替独立组数，也不向被测方传递标注。 */
@Component
public final class HoldoutAudit {
    public record Summary(int samples,int grouped,int groups,int fresh,int seen,int overlap,
                          int unknownSpeakers,boolean protectedRun,String stamp){}
    record Member(String sample,String family,String split,String used){}
    record Source(String sample,String track,String speaker){}
    private final JdbcTemplate db;
    public HoldoutAudit(JdbcTemplate db){this.db=db;}

    public Summary inspect(Plan plan){return inspect(plan,null);}
    private Summary inspect(Plan plan,String job){
        boolean lock=job!=null;
        if(!"FIXED".equals(plan.scope())||plan.samples().isEmpty())return null;
        Object[] ids=plan.samples().toArray();
        String marks=String.join(",",Collections.nCopies(ids.length,"?"));
        var all=db.query("""
            SELECT f.sample_id,h.family,h.split_name,h.used_job
            FROM vl_family_member f JOIN vl_holdout h ON h.family=f.family
            WHERE f.sample_id IN (
            """+marks+") ORDER BY h.family,f.sample_id"+(lock?" FOR UPDATE":""),
            (rs,i)->new Member(rs.getString(1),rs.getString(2),rs.getString(3),rs.getString(4)),ids);
        boolean relevant=all.stream().anyMatch(m->"HOLDOUT".equals(m.split())||m.used()!=null);
        if(!relevant&&!lock)return null;
        var sources=db.query("""
            SELECT c.sample_id,a.payload->>'$.track',a.payload->>'$.speaker'
            FROM vl_label_case c JOIN vl_annotation a ON a.id=c.annotation_id AND a.version=c.version
            WHERE c.sample_id IN (
            """+marks+") ORDER BY c.sample_id,c.annotation_id,c.version,c.position_no"+(lock?" FOR SHARE OF c":""),
            (rs,i)->new Source(rs.getString(1),rs.getString(2),Objects.toString(rs.getString(3),"")),ids);
        sources.addAll(db.query("""
            SELECT s.id,c.clip FROM vl_sample s JOIN JSON_TABLE(s.spec,'$.clips[*]' COLUMNS(clip VARCHAR(80) PATH '$')) c
            WHERE s.id IN (
            """+marks+") ORDER BY s.id,c.clip",(rs,i)->new Source(rs.getString(1),rs.getString(2),""),ids));
        if(!relevant){
            PlayedOrigins.earlier(db,job,sources);
            return null;
        }
        var history=SpeakerHistory.find(db,lock,sources);
        var associated=history.associated(sources);
        var earlier=PlayedOrigins.earlier(db,job,associated);
        history.includePlayedTracks(db,job,earlier);
        return summarize(plan.samples().size(),plan.signature(),plan.basis().isBlank()&&plan.selection()==null,
                all,associated,earlier);
    }

    static Summary summarize(int size,String signature,boolean standalone,List<Member> rows,List<Source> sources,Set<String> earlier){
        var bySample=new HashMap<String,String>();
        var fresh=new HashSet<String>();
        var seen=new HashSet<String>();
        for(var row:rows){
            if(row.used()!=null)seen.add(row.family());
            else if("HOLDOUT".equals(row.split()))fresh.add(row.family());
            else continue;
            bySample.put(row.sample(),row.family());
        }
        fresh.removeAll(seen);
        var links=new HashMap<String,Set<String>>();
        var known=new HashSet<String>();
        for(var src:sources){
            String family=bySample.get(src.sample());
            if(family==null)continue;
            if(src.track()!=null&&!src.track().isBlank())
                links.computeIfAbsent("t:"+src.track(),k->new HashSet<>()).add(family);
            String who=PlayedOrigins.normalize(src.speaker());
            if(!who.isBlank()){
                known.add(src.sample());
                links.computeIfAbsent(PlayedOrigins.speakerKey(who),k->new HashSet<>()).add(family);
            }
        }
        var shared=new HashSet<String>();
        links.forEach((key,group)->{
            if(group.size()>1)shared.addAll(group);
            if(earlier.contains(key))group.stream().filter(fresh::contains).forEach(shared::add);
        });
        int overlaps=shared.size();
        // 使用原计划签名和来源摘要。摘要仅在同一张清单、同一组设置仍未用过时一致。
        String stamp=standalone&&size==fresh.size()&&overlaps==0?
                Json.digest(List.of("first-holdout-v1",signature,rows,sources)):"";
        return new Summary(size,bySample.size(),fresh.size()+seen.size(),fresh.size(),seen.size(),overlaps,
                bySample.size()-known.size(),false,stamp);
    }

    void record(String id,Plan plan,String expected){
        var current=inspect(plan,id);
        boolean protectedRun=expected!=null;
        if(protectedRun&&(current==null||current.stamp().isBlank()||!current.stamp().equals(expected)))
            throw new Problem(409,"留出录音已使用或分组已变，请重新预检。未提交新的通话");
        if(current==null)return;
        var snapshot=new Summary(current.samples(),current.grouped(),current.groups(),current.fresh(),current.seen(),
                current.overlap(),current.unknownSpeakers(),protectedRun,"");
        db.update("INSERT INTO vl_job_cohort(job_id,evidence) VALUES(?,?)",id,Json.write(snapshot));
    }

    public Summary saved(String job){
        var result=db.query("SELECT evidence FROM vl_job_cohort WHERE job_id=?",
                (rs,n)->Json.read(rs.getString(1),Summary.class),job);
        return result.isEmpty()?null:result.getFirst();
    }
}
