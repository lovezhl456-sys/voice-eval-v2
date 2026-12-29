package cn.voicelab.replay.store;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.*;
import cn.voicelab.replay.engine.*;
import cn.voicelab.replay.compare.TrialDiff;
import cn.voicelab.replay.model.Scene;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

/** 运行只关联不可变修订。查询投递不读取正式电话、原声或模型配置。 */
@Service
public class RunStore {
    private final JdbcTemplate db;
    private final Revisions versions;
    public RunStore(JdbcTemplate db,Revisions versions){this.db=db;this.versions=versions;}
    public record Batch(String id,String mode,String suite,String prior,BuildInfo build,String state,
                        int capacity,int total,String note,String created,String updated){}
    public record Entry(String id,String job,int order,int position,String column,int round,String scene,String title,
                        int revision,String input,String protocol,String rules,String baseline,String previous,String state,String outcome,
                        String note,Trial.Summary summary,JsonNode comparison,JsonNode checks,int bytes,String fingerprint,
                        boolean hasTrack,String mode,BuildInfo build,String started){}
    public record Page(Batch job,List<Entry> rows,Map<String,Integer> counts,int inputs,int executions){}
    public record Stored(Entry entry,Scene scene,Trial trial){}
    public record Access(String scope,boolean playable,boolean restorable,String reason){}
    private static final String SELECT="""
        SELECT r.id,r.job_id,r.ordinal_no,r.case_no,r.slot,r.round_no,r.scene_id,v.title,v.revision,
          v.fingerprint,v.protocol,r.baseline_id,r.previous_id,r.state,r.outcome,r.note,r.summary,r.comparison,
          r.checks,LENGTH(r.evidence),r.evidence_hash,LENGTH(r.assistant),j.mode,j.build,v.body->>'$.rules',r.started_at
        FROM vl_media_run r JOIN vl_media_revision v ON v.id=r.scene_id JOIN vl_media_job j ON j.id=r.job_id
        """;
    private static Batch batch(ResultSet r,int i)throws SQLException{
        return new Batch(r.getString("id"),r.getString("mode"),r.getString("suite_id"),r.getString("prior_id"),
                Json.read(r.getString("build"),BuildInfo.class),r.getString("state"),r.getInt("capacity"),r.getInt("total"),
                r.getString("note"),r.getTimestamp("created").toInstant().toString(),r.getTimestamp("updated").toInstant().toString());
    }
    private static JsonNode optional(String json){return json==null?null:Json.parse(json);}
    private static Entry entry(ResultSet r,int i)throws SQLException{
        String summary=r.getString(17);
        return new Entry(r.getString(1),r.getString(2),r.getInt(3),r.getInt(4),r.getString(5),r.getInt(6),
                r.getString(7),r.getString(8),r.getInt(9),r.getString(10),r.getString(11),r.getString(25),r.getString(12),r.getString(13),
                r.getString(14),r.getString(15),r.getString(16),summary==null?null:Json.read(summary,Trial.Summary.class),
                optional(r.getString(18)),optional(r.getString(19)),r.getInt(20),r.getString(21),r.getInt(22)>0,
                r.getString(23),Json.read(r.getString(24),BuildInfo.class),r.getTimestamp(26)==null?null:r.getTimestamp(26).toInstant().toString());
    }
    public Entry one(String id){
        var list=db.query(SELECT+" WHERE r.id=?",RunStore::entry,Revisions.id(id));
        if(list.isEmpty())throw new Problem(404,"原实验投递不存在");
        return list.getFirst();
    }
    public List<Entry> recent(int page,String scene){
        require(page>=0&&page<10000,"运行页码无效");
        if(!scene.isEmpty())return db.query(SELECT+" WHERE r.scene_id=? ORDER BY r.updated DESC,r.id DESC LIMIT 40 OFFSET ?",
                RunStore::entry,Revisions.id(scene),page*40);
        return db.query(SELECT+" ORDER BY r.updated DESC,r.id DESC LIMIT 40 OFFSET ?",RunStore::entry,page*40);
    }
    public List<Batch> history(int page){
        require(page>=0&&page<10000,"任务页码无效");
        return db.query("SELECT * FROM vl_media_job ORDER BY created DESC,id DESC LIMIT 40 OFFSET ?",RunStore::batch,page*40);
    }
    public Batch batch(String id){
        var list=db.query("SELECT * FROM vl_media_job WHERE id=?",RunStore::batch,Revisions.id(id));
        if(list.isEmpty())throw new Problem(404,"未找到实验任务");
        return list.getFirst();
    }
    // 旧实验没有启动时间，只计确定已进入执行的状态。中断的未测项不能计入执行分母。
    static boolean executed(String started,String state,String outcome){
        return started!=null||Set.of("DONE","FAILED","RUNNING").contains(state)||
                ("INTERRUPTED".equals(state)&&"INTERRUPTED".equals(outcome));
    }
    @org.springframework.transaction.annotation.Transactional(readOnly=true)
    public Page page(String id){
        var job=batch(id);
        var rows=db.query(SELECT+" WHERE r.job_id=? ORDER BY r.ordinal_no",RunStore::entry,id);
        Map<String,Integer> counts=new TreeMap<>();
        Set<String> inputs=new HashSet<>();
        int executions=0;
        for(var row:rows){
            counts.merge(row.outcome(),1,Integer::sum);
            inputs.add(row.input());
            if(executed(row.started(),row.state(),row.outcome()))executions++;
        }
        return new Page(job,rows,counts,inputs.size(),executions);
    }
    private Trial.Detail detail(Entry item){
        require(item.bytes()>0,"没有完整过程，请查看缺失原因及留存音轨");
        var value=Tape.unpack(db.queryForObject("SELECT evidence FROM vl_media_run WHERE id=?",byte[].class,item.id()),item.fingerprint());
        require(value.plan()!=null&&item.input().equals(value.plan().inputHash())&&item.summary()!=null&&item.summary().equals(value.summary()),
                "原投递与场景或过程摘要不一致");
        require(value.steps()!=null&&Audit.stepsHash(value.steps()).equals(value.summary().stepHash()),"过程步骤指纹不符");
        cn.voicelab.replay.compare.Checkpoints.at(value,0);
        int i=0;
        for(var step:value.steps())if(step.sourceSeq()>0){
            require(value.received()!=null&&i<value.received().size(),"缺少接收记录的前缀");
            var packet=value.received().get(i++);
            require(packet.event()!=null&&packet.seq()==step.sourceSeq()&&packet.frame()==step.frame()&&packet.phase()==step.phase()&&
                    packet.event().kind().name().equals(step.action())&&packet.event().samples()==step.sourceSamples(),
                    "源包与操作步骤不一致");
        }
        require(value.received()!=null&&i==value.received().size(),"接收记录与步骤数量不一致");
        return value;
    }
    public Trial.Detail detail(String id){return detail(one(id));}
    public record Review(Entry entry,Access access,Trial.Detail detail){}
    public Access access(String id){return review(id).access();}
    // 打开时间轴只解压、校验一次。凭据损坏只影响对应投递，不用已损坏的内容继续计算。
    public Review review(String id){
        var item=one(id);
        boolean track=item.hasTrack();
        if(track){
            try{readAudio(item,true);}catch(Problem invalid){
                return new Review(item,new Access("NONE",false,false,invalid.getMessage()),null);
            }
        }
        if(item.summary()==null||item.fingerprint()==null||item.bytes()==0){
            return new Review(item,new Access(track?"LISTEN":"NONE",track,false,"投递未保存完整媒体过程或音轨"),null);
        }
        Trial.Detail tape;
        try{tape=detail(item);}catch(Problem invalid){
            return new Review(item,new Access(track?"LISTEN":"NONE",track,false,invalid.getMessage()),null);
        }
        if(!track)return new Review(item,new Access("NONE",false,false,"未取得可核实的输出轨，不能证明写入结果"),tape);
        boolean usable=TrialDiff.full(tape)&&!tape.received().isEmpty()&&!tape.steps().isEmpty();
        if(usable){
            try{VirtualReplay.received(versions.scene(item.scene()),tape);}
            catch(Problem invalid){return new Review(item,new Access("LISTEN",true,false,invalid.getMessage()),tape);}
        }
        String scope=tape.summary().scope();
        String reason=!usable?"记录未覆盖完整采集过程，只能复听或核对留存区间":
                scope.equals("QUEUE")?"只复算归一化样点，缺少原始分包和解码依据":"合成信号和完整接收次序均可核对";
        return new Review(item,new Access(usable?scope:"LISTEN",true,usable,reason),tape);
    }
    public Stored read(String id){
        var item=one(id);
        var scene=versions.scene(item.scene());
        var evidence=detail(item);
        short[] assistant=readAudio(item,true);
        return new Stored(item,scene,new Trial(evidence,new short[0],assistant));
    }
    private short[] readAudio(Entry item,boolean assistant){
        String sql=assistant?"SELECT assistant FROM vl_media_run WHERE id=?":"SELECT caller FROM vl_media_run WHERE id=?";
        var bytes=db.queryForObject(sql,byte[].class,item.id());
        require(bytes!=null&&bytes.length%2==0&&bytes.length<=2_000_000,"音轨不存在或超过观测范围");
        if(assistant&&item.summary()!=null)require(Json.hash(bytes).equals(item.summary().pcmHash())&&bytes.length==item.summary().frames()*640,"助手轨摘要发生变化，不能据此核对");
        return Audio.unpack(bytes);
    }
    public byte[] wav(String id,String channel,int from,int until){
        var item=one(id);
        require(Set.of("caller","assistant","mixed").contains(channel),"没有此声道");
        var x=readAudio(item,!channel.equals("caller"));
        if(channel.equals("mixed"))x=Audio.mix(readAudio(item,false),x);
        int start=from<0?-1:Math.min(x.length,Math.min(60000,from)*16);
        int end=until==0?x.length:Math.min(x.length,Math.min(60000,until)*16);
        require(start>=0&&end>start,"该区间没有可播放的声音");
        return Audio.wav(Arrays.copyOfRange(x,start,end));
    }
}
