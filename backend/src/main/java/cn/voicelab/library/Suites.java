package cn.voicelab.library;

import cn.voicelab.common.*;
import java.util.*;
import java.util.stream.IntStream;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class Suites {
    public record Group(String id,String name,List<String> samples,String source,boolean paused,int version) {}
    public record Edit(int version,Boolean paused,List<String> append){}
    public record Split(String family,String split,List<String> samples){}
    @Transactional
    public Group edit(String id,Edit edit){
        var rows=db.queryForList("SELECT * FROM vl_suite WHERE id=? FOR UPDATE",id);
        require(!rows.isEmpty(),"自建回归集不存在");
        var row=rows.get(0);
        if(((Number)row.get("version")).intValue()!=edit.version())throw new Problem(409,"回归集已修改，请先刷新");
        var ids=new LinkedHashSet<>(Arrays.asList(Json.read(row.get("samples").toString(),String[].class)));
        boolean demo=library.get(ids.iterator().next()).source().equals("DEMO");
        if(edit.append()!=null)for(String key:edit.append()){
            var sample=library.get(key);
            require(!sample.source().equals("LIVE") && demo==sample.source().equals("DEMO"),"不能混入示例或来电录音");
            ids.add(sample.id());
        }
        require(ids.size()<=400,"回归集最多 400 题");
        boolean pause=edit.paused()==null?Boolean.TRUE.equals(row.get("paused")):edit.paused();
        db.update("UPDATE vl_suite SET samples=?,paused=?,version=version+1 WHERE id=?",Json.write(ids),pause,id);
        revision(id);
        return new Group(id,row.get("name").toString(),List.copyOf(ids),(String)row.get("source_job"),pause,edit.version()+1);
    }
    private void revision(String id){
        db.update("INSERT INTO vl_suite_revision(suite_id,version,samples,paused) SELECT id,version,samples,paused FROM vl_suite WHERE id=?",id);
    }
    public Object history(String id){
        return db.queryForList("SELECT version,paused,samples,created FROM vl_suite_revision WHERE suite_id=? ORDER BY version DESC",id);
    }
    public Object splits(){
        return db.queryForList("""
            SELECT h.family,h.split_name splitName,h.used_job usedJob,f.sample_id sample,s.title
            FROM vl_holdout h JOIN vl_family_member f ON f.family=h.family JOIN vl_sample s ON s.id=f.sample_id
            ORDER BY h.updated DESC,h.family
            """);
    }
    @Transactional
    public Object split(Split split){
        require(Set.of("DEVELOP","HOLDOUT","REGRESSION").contains(split.split()),"无效的分组");
        var name=Problem.label(split.family(),100,"同源组");
        require(split.samples()!=null&&!split.samples().isEmpty()&&split.samples().size()<=400,"请选择同源录音");
        db.update("INSERT IGNORE INTO vl_holdout(family,split_name) VALUES(?,?)",name,split.split());
        var current=db.queryForMap("SELECT * FROM vl_holdout WHERE family=? FOR UPDATE",name);
        require(current.get("used_job")==null||split.split().equals("REGRESSION"),"用过的留出组只能转为回归题");
        for(String sample:split.samples()){
            require(library.get(sample).source().equals("USER"),"留出题请选择自有录音");
            if(split.split().equals("HOLDOUT"))require(db.queryForObject("""
                SELECT COUNT(*) FROM vl_run r JOIN vl_sample a ON r.sample_id=a.id JOIN vl_sample b ON b.id=?
                 WHERE JSON_OVERLAPS(a.spec->'$.clips',b.spec->'$.clips')
                """,Integer.class,sample)==0,"同一录音已评测，不能重新作为独立留出题");
            require(db.queryForObject("""
                SELECT count(*) FROM vl_family_member f JOIN vl_sample a ON f.sample_id=a.id JOIN vl_sample b ON b.id=?
                WHERE f.family<>? AND JSON_OVERLAPS(a.spec->'$.clips',b.spec->'$.clips')
                """,Integer.class,sample,name)==0,"该录音已经属于其他同源组");
            db.update("INSERT IGNORE INTO vl_family_member(sample_id,family) VALUES(?,?)",sample,name);
        }
        db.update("UPDATE vl_holdout SET split_name=?,updated=NOW(3) WHERE family=?",split.split(),name);
        return splits();
    }
    private final JdbcTemplate db;
    private final Library library;
    public Suites(JdbcTemplate db,Library library){this.db=db;this.library=library;}

    @Transactional
    public Group create(Group group) {
        var ids=group.samples();
        require(ids!=null && !ids.isEmpty() && ids.size()<=400 && new HashSet<>(ids).size()==ids.size()
                && ids.stream().noneMatch(Objects::isNull),"请选择不重复的录音");
        String source=group.source();
        boolean demo=false;
        for(String id:ids){
            var sample=library.get(id);
            require(!sample.source().equals("LIVE"),"来电录音需先导入用例库后再复测");
            if(sample.source().equals("DEMO"))demo=true;
            if(source!=null && !source.isBlank())
                require(db.queryForObject("SELECT count(*) FROM vl_run WHERE job_id=? AND sample_id=?",
                    Integer.class,source,id)>0,"题目与来源任务不一致");
        }
        require(!demo || ids.stream().allMatch(id->library.get(id).source().equals("DEMO")),"请将示例与自己的录音分开");
        String id=UUID.randomUUID().toString(),name=Problem.label(group.name(),100,"题集名称");
        db.update("INSERT INTO vl_suite(id,name,source_job,samples) VALUES(?,?,?,?)",id,name,source,Json.write(ids));
        revision(id);return new Group(id,name,ids,source,false,1);
    }

    public List<Group> all(List<Sample> samples,boolean bench) {
        List<Group> groups=new ArrayList<>();
        if(bench){
            Map<Integer,String> order=new HashMap<>();
            for(var s:samples)if(s.originalNo()!=null) order.put(s.originalNo(),s.id());
            preset(groups,order,"daily","日常开发",4,24,34,62,72,86,104,109);
            preset(groups,order,"important","重要修改",4,64,89,114,52,111,62,99,34,97,108,73,113,10,104,30);
            preset(groups,order,"full","全量评测",IntStream.rangeClosed(1,120).toArray());
            ChineseBench.preset(samples).ifPresent(groups::add);
        }
        groups.addAll(db.query("SELECT * FROM vl_suite ORDER BY created DESC",(r,i)->new Group(
                r.getString("id"),r.getString("name"),Arrays.asList(Json.read(r.getString("samples"),String[].class)),
                r.getString("source_job"),r.getBoolean("paused"),r.getInt("version"))));
        return groups;
    }

    private void preset(List<Group> groups,Map<Integer,String> map,String id,String name,int... numbers){
        List<String> ids=Arrays.stream(numbers).mapToObj(map::get).toList();
        if(ids.stream().allMatch(Objects::nonNull))groups.add(new Group(id,name,ids,"BENCH",false,1));
    }
}
