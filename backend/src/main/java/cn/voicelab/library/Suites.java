package cn.voicelab.library;

import cn.voicelab.common.*;
import java.util.*;
import java.util.stream.IntStream;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

@Service
public class Suites {
    public record Group(String id,String name,List<String> samples,String source) {}
    private final JdbcTemplate db;
    private final Library library;
    public Suites(JdbcTemplate db,Library library){this.db=db;this.library=library;}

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
        return new Group(id,name,ids,source);
    }

    public List<Group> all(List<Sample> samples,boolean bench) {
        List<Group> groups=new ArrayList<>();
        if(bench){
            Map<Integer,String> order=new HashMap<>();
            for(var s:samples)if(s.originalNo()!=null) order.put(s.originalNo(),s.id());
            preset(groups,order,"daily","日常开发",4,24,34,62,72,86,104,109);
            preset(groups,order,"important","重要修改",4,64,89,114,52,111,62,99,34,97,108,73,113,10,104,30);
            preset(groups,order,"full","全量评测",IntStream.rangeClosed(1,120).toArray());
        }
        groups.addAll(db.query("SELECT * FROM vl_suite ORDER BY created DESC",(r,i)->new Group(
                r.getString("id"),r.getString("name"),Arrays.asList(Json.read(r.getString("samples"),String[].class)),
                r.getString("source_job"))));
        return groups;
    }

    private void preset(List<Group> groups,Map<Integer,String> map,String id,String name,int... numbers){
        List<String> ids=Arrays.stream(numbers).mapToObj(map::get).toList();
        if(ids.stream().allMatch(Objects::nonNull))groups.add(new Group(id,name,ids,"BENCH"));
    }
}
