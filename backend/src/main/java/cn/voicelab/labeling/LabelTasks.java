package cn.voicelab.labeling;

import cn.voicelab.common.*;
import java.util.*;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class LabelTasks {
    public record Entry(String id,int version){}
    public record Submit(String requestId,String engine,List<Entry> entries){}
    public record Control(String operation){}
    public record Ref(String annotation,String task){}
    public record GroupControl(List<Ref> entries,String operation){}
    public record Outcome(String task,String state,String notice){}
    private final Labels labels;
    private final LabelEngine engine;
    private final JdbcTemplate db;
    public LabelTasks(Labels labels,LabelEngine engine,JdbcTemplate db){
        this.labels=labels;this.engine=engine;this.db=db;
    }
    private static final String SUMMARY="""
        SELECT id,annotation_id AS annotation,base_version AS baseVersion,engine,state,
               total,done,output_version AS outputVersion,notice,created,updated,
               metadata->>'$.algorithm' AS algorithm,metadata->>'$.fingerprint' AS fingerprint
        FROM vl_label_task
        """;
    private static final String COMPACT="""
            SELECT id,annotation_id AS annotation,engine,state,total,done,output_version AS outputVersion,
                IF(state IN ('FAILED','PAUSED','INTERRUPTED'),notice,'') AS notice,created,updated
            FROM vl_label_task
            """;
    public Map<String,Object> capabilities(){return Map.of("available",engine.available());}
    public Map<String,Object> overview(boolean compact){
        return Map.of("available",engine.available(),"tasks",latest(compact,null));
    }
    // 恢复的旧预标可能早于已结束的新任务。进行中优先，结束后以最后一次状态变动为准。
    private List<Map<String,Object>> latest(boolean compact,List<String> ids){
        String where=ids==null?"":"WHERE annotation_id IN ("+String.join(",",Collections.nCopies(ids.size(),"?"))+")";
        return db.queryForList((compact?COMPACT:SUMMARY)+"""
            WHERE id IN (SELECT latest FROM (SELECT id latest,ROW_NUMBER() OVER
                (PARTITION BY annotation_id ORDER BY state IN ('QUEUED','RUNNING') DESC,updated DESC,created DESC,id DESC) rn
                FROM vl_label_task %s) x WHERE rn=1)
            ORDER BY created DESC,id DESC
            """.formatted(where),ids==null?new Object[0]:ids.toArray());
    }
    // 轮询只取列表上仍在处理的任务。结束时从同一事务快照读回受影响的标注摘要。
    @Transactional(readOnly=true)
    public Object watch(List<String> ids){
        require(ids!=null&&!ids.isEmpty()&&ids.size()<=200&&ids.stream().allMatch(k->k!=null&&!k.isBlank()&&k.length()<=100)
                &&new HashSet<>(ids).size()==ids.size(),"请选 1 至 200 份不同的录音查看进度");
        var tasks=latest(true,ids);
        var closed=tasks.stream().filter(t->!Set.of("QUEUED","RUNNING").contains(t.get("state")))
                .map(t->t.get("annotation").toString()).toList();
        return Map.of("tasks",tasks,"records",labels.summaryRows(closed));
    }
    public Object history(String id){
        return db.queryForList(SUMMARY+" WHERE annotation_id=? ORDER BY created DESC,id DESC",id);
    }
    public List<JsonNode> parts(String id,String task){
        return db.query("""
            SELECT c.payload FROM vl_label_chunk c JOIN vl_label_task t ON t.id=c.task_id
            WHERE t.annotation_id=? AND c.task_id=? ORDER BY c.position_no
            """,(rs,n)->Json.parse(rs.getString(1)),id,task);
    }
    @Transactional
    public Object start(Submit command){
        require(command.requestId()!=null&&command.requestId().matches("[a-zA-Z0-9_-]{12,80}"),"本次请求编号无效");
        require("basic".equals(command.engine())||"local".equals(command.engine()),"请选择预标方式");
        require(command.entries()!=null&&!command.entries().isEmpty()&&command.entries().size()<=200,"请每次选择 1 至 200 份录音");
        var ids=new LinkedHashMap<String,String>();
        var entries=new TreeMap<String,Integer>();
        for(var e:command.entries()){
            require(e!=null&&e.id()!=null&&entries.put(e.id(),e.version())==null,"录音编号缺失或重复");
        }
        for(var entry:entries.entrySet()){
            String id=entry.getKey();
            var doc=labels.get(id,0,true);
            var old=db.queryForList("SELECT id,engine,base_version FROM vl_label_task WHERE annotation_id=? AND request_id=?",
                    id,command.requestId());
            if(!old.isEmpty()){
                var row=old.getFirst();
                require(row.get("engine").equals(command.engine())&&entry.getValue().equals(row.get("base_version")),"请求已用于其他预标条件");
                ids.put(id,row.get("id").toString());continue;
            }
            if(doc.path("version").asInt()!=entry.getValue())throw new Problem(409,"标注已有新版本，请重新选择");
            if(command.engine().equals("local")){
                require(engine.available(),"本机语音引擎未连接，可选基础分段或手工标注");
                require(doc.path("lang").asText().matches("[a-zA-Z-]{2,15}"),"本机语音引擎需要语种代码，例如 zh、id 或 en");
            }
            var pending=db.queryForList("""
                    SELECT id FROM vl_label_task WHERE annotation_id=? AND state IN ('RUNNING','QUEUED') FOR UPDATE
                    """,String.class,id);
            require(pending.isEmpty(),"已有该录音的预标任务，请查看当前进度");
            String task=UUID.randomUUID().toString();
            db.update("""
                    INSERT INTO vl_label_task(id,annotation_id,base_version,request_id,engine,state)
                    VALUES(?,?,?,?,?,'QUEUED')
                    """,task,id,entry.getValue(),command.requestId(),command.engine());
            ids.put(id,task);
        }
        return Map.of("tasks",ids);
    }

    @Transactional
    public Object control(String id,String task,Control body){
        return Map.of("state",change(id,task,body.operation()));
    }

    @Transactional
    public List<Outcome> controlGroup(GroupControl command){
        require(command!=null&&command.entries()!=null&&!command.entries().isEmpty()&&command.entries().size()<=200,
                "请每次操作 1 至 200 份预标");
        require("pause".equals(command.operation())||"resume".equals(command.operation()),"不支持该预标操作");
        var sorted=new TreeMap<String,String>();
        for(var ref:command.entries()){
            require(ref!=null&&ref.annotation()!=null&&ref.task()!=null&&sorted.put(ref.annotation(),ref.task())==null,
                    "一份录音只能选择一个任务");
        }
        var outcomes=new ArrayList<Outcome>();
        // 与批量启动的锁顺序相同。已经跑完的项目只反馈状态，不影响同组其他任务。
        for(var entry:sorted.entrySet()){
            try{
                String state=change(entry.getKey(),entry.getValue(),command.operation());
                outcomes.add(new Outcome(entry.getValue(),state,""));
            }catch(Problem conflict){
                outcomes.add(new Outcome(entry.getValue(),"UNCHANGED",conflict.getMessage()));
            }
        }
        return outcomes;
    }

    private String change(String id,String task,String operation){
        require(LabelVersions.lockCurrent(db,id)>0,"未找到录音");
        var matches=db.queryForList("SELECT state,engine FROM vl_label_task WHERE annotation_id=? AND id=? FOR UPDATE",id,task);
        require(!matches.isEmpty(),"未找到这份录音的预标任务");
        var row=matches.getFirst();
        String state=row.get("state").toString();
        String next;
        String message;
        if("pause".equals(operation)){
            require(Set.of("RUNNING","QUEUED").contains(state),"只能暂停执行中或排队中的任务");
            next="PAUSED";message="已暂停，已完成的建议可查看";
        }else{
            require("resume".equals(operation)&&Set.of("FAILED","PAUSED","INTERRUPTED").contains(state),"只能继续已暂停或中断的任务");
            require(row.get("engine").equals("basic")||engine.available(),"请先恢复本机语音引擎");
            require(db.queryForObject("""
                    SELECT COUNT(*) FROM vl_label_task WHERE annotation_id=? AND state IN ('QUEUED','RUNNING')
                    """,Integer.class,id)==0,"已有另一份任务执行中");
            next="QUEUED";message="继续原任务，保留上次完成的位置";
        }
        db.update("UPDATE vl_label_task SET state=?,notice=? WHERE id=?",next,message,task);
        return next;
    }
}
