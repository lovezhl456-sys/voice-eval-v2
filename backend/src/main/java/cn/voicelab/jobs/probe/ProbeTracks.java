package cn.voicelab.jobs.probe;

import cn.voicelab.common.*;
import cn.voicelab.audio.Audio;
import cn.voicelab.evaluation.fixed.FixedPlayback;
import java.util.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import static cn.voicelab.common.Problem.require;
import static cn.voicelab.jobs.probe.TrackStore.*;

/** 每路各自提交。只有明确的内容校验错误会改变可用性，访问异常由原请求重试。 */
@Service
public class ProbeTracks {
    private static final Logger LOG=LoggerFactory.getLogger(ProbeTracks.class);
    public record Track(String role,String state,int samples,String digest,Long readyMs,List<Integer> peaks,
                        String issue,Long checkedMs) {}
    private static final List<String> ROLES=List.of("CALLER","REMOTE","MIX");
    private static final Map<String,String> LABELS=Map.of("CALLER","主叫","REMOTE","对端","MIX","合听");
    private final TransactionTemplate tx;
    private final TrackStore store;

    public ProbeTracks(JdbcTemplate db,TransactionTemplate tx){
        this.tx=tx;store=new TrackStore(db);
    }
    public List<Track> list(String id){return store.list(id);}

    static String recording(List<Track> tracks){
        if(tracks.stream().noneMatch(t->audible(t.state())))return "FAILED";
        // 波形是可重建的显示数据，不参与实录可听范围或录音筛选。
        if(tracks.size()!=3||tracks.stream().anyMatch(t->!"READY".equals(t.state())))
            return "PARTIAL";
        return "READY";
    }

    private boolean write(String id,String role,short[] pcm,boolean partial){
        if(pcm.length==0)return false;
        try{
            tx.executeWithoutResult(s->store.save(id,role,pcm,partial));
            return true;
        }catch(RuntimeException ex){return false;}
    }

    private void cacheWaveform(String id,String role,short[] pcm){
        try{store.peaks(id,role,pcm);}
        catch(DataAccessException failure){
            // 录音已经独立提交。单轨峰值写入失败不能阻止其他轨道的封存。
            LOG.warn("固定拨测 {} 波形待重建，类别 {}",role,failure.getClass().getSimpleName());
        }
    }

    public String archive(String id,FixedPlayback.Result result){
        if(result.caller().length==0)return "NONE";
        boolean partial=!"COMPLETE".equals(result.delivery()),lost=!result.report().checks().gaps().isEmpty();
        boolean left=write(id,"CALLER",result.caller(),partial);
        boolean right=write(id,"REMOTE",result.remote(),partial||lost);
        if(!left&&!right)return "FAILED";
        try{
            if(left)cacheWaveform(id,"CALLER",result.caller());
            if(right)cacheWaveform(id,"REMOTE",result.remote());
            if(left&&right){
                short[] mix=Audio.mix(result.caller(),result.remote());
                if(!write(id,"MIX",mix,partial||lost))return "PARTIAL";
                cacheWaveform(id,"MIX",mix);
            }
            return recording(store.list(id));
        }catch(RuntimeException ex){return "PARTIAL";}
    }

    record Check(Stored raw,String state,String reason,short[] pcm){
        boolean valid(){return pcm!=null;}
        boolean changed(){return !reason.equals(raw.issue())||!raw.missingRow()&&!state.equals(raw.state());}
    }

    static Check inspect(Stored track){
        if(track.missingRow()||track.wav()==null||track.wav().length==0)
            return new Check(track,"MISSING","录音原件缺失",null);
        if(!Json.hash(track.wav()).equals(track.digest())||!Objects.equals(track.digest(),track.storedHash()))
            return new Check(track,"CORRUPT","录音摘要不符",null);
        try{
            var pcm=Audio.annotationTrack(track.wav());
            if(pcm.length!=track.samples()||pcm.length!=track.storedSamples())
                return new Check(track,"CORRUPT","录音长度与封存记录不符",null);
            return new Check(track,track.grade(),"",pcm);
        }catch(Problem invalid){return new Check(track,"CORRUPT","录音格式不可解码",null);}
    }

    private Check verify(String id,String role){
        var raw=store.load(id,role);
        if(raw==null)return null;
        var check=inspect(raw);
        if(check.changed())store.mark(id,raw,check.state(),check.reason());
        return check;
    }

    // 只在用户打开单通时核实三条轨道。列表、统计、下载和已归档详情的轻量轮询均不读音频。
    public void checkOnOpen(String id){
        try{
            if(store.archived(id))tx.executeWithoutResult(s->audit(id));
        }catch(DataAccessException e){throw new Problem(503,"原件暂时无法核对，请重试。上次核验结果保留");}
    }

    public byte[] audio(String id,String role){
        require(ROLES.contains(role),"未知声道");
        Check checked;
        try{
            checked=tx.execute(s->{
                store.lock(id);
                var current=verify(id,role);
                if(current!=null&&current.changed()){
                    // 确认异常或恢复时只复核这一通，避免三轨都缺失仍误报部分可听。
                    for(String other:ROLES)if(!other.equals(role))verify(id,other);
                    store.refresh(id);
                }
                return current;
            });
        }catch(DataAccessException e){throw new Problem(503,"录音暂时无法读取，请重试。上次核验结果保留");}
        // 先提交已确认的核验结论，再向播放器返回错误。
        if(checked==null)throw new Problem(404,"此通没有该录音或仍在准备");
        if(!checked.valid())throw new Problem(409,LABELS.get(role)+" · "+checked.reason()+"，请检查原件");
        return checked.raw().wav();
    }

    public List<Track> rebuild(String id){
        // 重建可能遇到写入异常。第一笔事务独立保留已核实的损坏，防止派生操作将其一起回滚。
        try{
            if(Boolean.TRUE.equals(tx.execute(s->audit(id).isEmpty())))return List.of();
            return repair(id);
        }catch(DataAccessException e){
            throw new Problem(503,"读取或保存录音暂时失败，可再次核对。已保留原件");
        }
    }

    private Map<String,Check> audit(String id){
        String before=store.lock(id);
        require(!"PENDING".equals(before),"通话或录音尚未归档");
        var checks=new LinkedHashMap<String,Check>();
        for(String role:ROLES){
            var status=verify(id,role);
            if(status!=null)checks.put(role,status);
        }
        if(checks.values().stream().anyMatch(Check::changed))store.refresh(id);
        return checks;
    }

    private List<Track> repair(String id){
        List<Track> result=tx.execute(s->{
            var checks=audit(id);
            for(var c:checks.values())if(c.valid())store.peaks(id,c.raw().role(),c.pcm());
            var left=checks.get("CALLER");var right=checks.get("REMOTE");var mix=checks.get("MIX");
            if(left!=null&&left.valid()&&right!=null&&right.valid()&&(mix==null||!mix.valid())){
                store.recoverMix(id,mix==null?null:mix.raw(),Audio.mix(left.pcm(),right.pcm()),
                        !"READY".equals(left.state())||!"READY".equals(right.state()));
            }
            store.refresh(id);
            return store.list(id);
        });
        var problems=result.stream().filter(t->!audible(t.state())).map(t->LABELS.get(t.role())+" · "+t.issue()).toList();
        if(!problems.isEmpty())throw new Problem(409,String.join("，",problems)+"。已保留可用轨道，请恢复原件后重新核对");
        return result;
    }
}
