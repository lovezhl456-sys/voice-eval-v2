package cn.voicelab.jobs;

import cn.voicelab.common.*;
import cn.voicelab.systems.Targets;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 保存固定任务的选择，不保存外发授权、预算、请求号或连接配置。 */
@Service
public class Recipes {
    private final JdbcTemplate db;
    private final Planner planner;
    private final Targets targets;
    public record Create(String name,Plan.Input input){}
    public record Change(boolean archived){}
    private record Stored(Plan.Input input,List<String> versions,String rules,String routeHash){}
    public Recipes(JdbcTemplate db,Planner planner,Targets targets){
        this.db=db;this.planner=planner;this.targets=targets;
    }

    @Transactional
    public Object create(Create request){
        var input=request.input();
        require(input!=null && input.mode()!=null && Set.of("DIRECT","PHONE","PCMA").contains(input.mode())
                && Objects.toString(input.basis(),"").isBlank()&&input.selection()==null,
                "仅普通固定录音任务可以保存为方案，局部复测请保留原报告");
        String name=Problem.label(request.name(),100,"方案名");
        var checked=planner.preview(input,false,false);
        var names=checked.targets().stream().map(id->{
            var target=targets.get(id);
            return target.name()+" · "+target.revision();
        }).toList();
        String id=UUID.randomUUID().toString();
        var value=new Stored(checked.input(),names,checked.rules(),checked.routeHash());
        db.update("INSERT INTO vl_snapshot(id,kind,title,payload) VALUES(?,'recipe',?,?)",id,name,Json.write(value));
        return Map.of("id",id);
    }

    public Object list(boolean archived){
        return db.query("""
                SELECT id,title,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%sZ') created,
                JSON_LENGTH(payload->'$.input.samples') samples,payload->>'$.input.mode' mode,
                payload->'$.versions' versions,payload->>'$.input.repeats' repeats FROM vl_snapshot
                WHERE kind=? ORDER BY created DESC,id
                """,(r,i)->Map.of("id",r.getString("id"),"name",r.getString("title"),
                "created",r.getString("created"),"mode",r.getString("mode"),"samples",r.getInt("samples"),
                "repeats",r.getInt("repeats"),"versions",Json.parse(r.getString("versions"))),
                archived?"recipe_hidden":"recipe");
    }

    public Object open(String id){
        var stored=db.query("SELECT payload FROM vl_snapshot WHERE kind='recipe' AND id=?",
                (rs,i)->Json.read(rs.getString("payload"),Stored.class),id);
        if(stored.isEmpty())throw new Problem(404,"方案已归档或不存在，请刷新列表");
        var value=stored.get(0);
        var warnings=new ArrayList<String>();
        try{
            var current=planner.preview(value.input(),false,false);
            if(!value.routeHash().equals(current.routeHash()))warnings.add("线路已变，请核对本次接入方式");
            if(!value.rules().equals(current.rules()))warnings.add("采集口径已更新，请重新检查可比性");
        }catch(Problem p){
            warnings.add(p.getMessage());
        }
        return Map.of("input",value.input(),"versions",value.versions(),"warnings",warnings);
    }

    public Object archive(String id,boolean archived){
        int changed=db.update("UPDATE vl_snapshot SET kind=? WHERE id=? AND kind=?",
                archived?"recipe_hidden":"recipe",id,archived?"recipe":"recipe_hidden");
        if(changed!=1)throw new Problem(409,"该方案状态已变化，请刷新");
        return Map.of("archived",archived);
    }
}
