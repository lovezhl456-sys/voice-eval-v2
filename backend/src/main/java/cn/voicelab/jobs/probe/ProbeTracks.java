package cn.voicelab.jobs.probe;

import cn.voicelab.common.*;
import cn.voicelab.audio.Audio;
import cn.voicelab.evaluation.fixed.FixedPlayback;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

/** 两路原件分别提交。派生轨和波形出错时保留原件，不从计划伪造丢失的送音。 */
@Service
public class ProbeTracks {
    private final JdbcTemplate db;
    public record Track(String role,String state,int samples,String digest,Long readyMs,List<Integer> peaks){}
    public ProbeTracks(JdbcTemplate db){this.db=db;}
    public byte[] audio(String id,String role){
        require(List.of("CALLER","REMOTE","MIX").contains(role),"未知声道");
        var rows=db.query("SELECT wav,digest FROM vl_probe_track WHERE call_id=? AND role_name=?",
                (r,n)->{
                    var wav=r.getBytes(1);
                    require(wav!=null&&Json.hash(wav).equals(r.getString(2)),"录音摘要不符，请检查原件");
                    return wav;
                },id,role);
        if(rows.isEmpty())throw new Problem(404,"此通没有该录音或仍在准备");
        return rows.getFirst();
    }
    public List<Track> list(String id){
        return db.query("""
            SELECT role_name,state,samples,digest,ready_ms,peaks FROM vl_probe_track WHERE call_id=?
            """,(r,n)->new Track(r.getString(1),r.getString(2),r.getInt(3),r.getString(4),(Long)r.getObject(5),
                r.getString(6)==null?List.of():Arrays.asList(Json.read(r.getString(6),Integer[].class))),id);
    }
    private void peaks(String id,String role,short[] pcm){
        int span=Math.max(320,(pcm.length+899)/900);
        var bins=new ArrayList<Integer>();
        for(int i=0;i<pcm.length;i+=span){
            int max=0;
            for(int j=i;j<Math.min(i+span,pcm.length);j++)max=Math.max(max,Math.abs((int)pcm[j]));
            bins.add(max);
        }
        db.update("UPDATE vl_probe_track SET peaks=? WHERE call_id=? AND role_name=?",Json.write(bins),id,role);
    }
    private void save(String id,String role,short[] pcm,boolean partial){
        if(pcm.length==0)return;
        byte[] wav=Audio.wav(pcm);
        String hash=Json.hash(wav);
        require(Audio.annotationTrack(wav).length==pcm.length,"录音长度核对失败");
        db.update("""
            INSERT INTO vl_probe_track(call_id,role_name,state,samples,digest,ready_ms,wav)
            VALUES(?,?,?,?,?,?,?)
            """,id,role,partial?"PARTIAL":"READY",pcm.length,hash,System.currentTimeMillis(),wav);
    }
    public String archive(String id,FixedPlayback.Result result){
        if(result.caller().length==0)return "NONE";
        boolean partial=!"COMPLETE".equals(result.delivery()),lost=!result.report().checks().gaps().isEmpty();
        boolean left=false,right=false;
        try{save(id,"CALLER",result.caller(),partial);left=true;}catch(RuntimeException ignored){}
        if(result.remote().length>0)try{save(id,"REMOTE",result.remote(),partial||lost);right=true;}catch(RuntimeException ignored){}
        if(!left&&!right)return "FAILED";
        try{
            if(left)peaks(id,"CALLER",result.caller());
            if(right)peaks(id,"REMOTE",result.remote());
            if(left&&right){
                short[] mix=Audio.mix(result.caller(),result.remote());
                save(id,"MIX",mix,partial||lost);
                peaks(id,"MIX",mix);
            }
        }catch(RuntimeException e){return "PARTIAL";}
        return left&&right&&!partial&&!lost?"READY":"PARTIAL";
    }
    public List<Track> rebuild(String id){
        var rows=db.queryForList("""
            SELECT recording FROM vl_probe_call WHERE id=? AND ended_ms IS NOT NULL AND recording<>'PENDING'
            """,String.class,id);
        require(!rows.isEmpty(),"通话或录音尚未归档");
        var tracks=list(id);
        var data=new HashMap<String,short[]>();
        for(var track:tracks){
            var pcm=Audio.annotationTrack(audio(id,track.role()));
            peaks(id,track.role(),pcm);
            data.put(track.role(),pcm);
        }
        if(data.containsKey("CALLER")&&data.containsKey("REMOTE")&&!data.containsKey("MIX")){
            var pcm=Audio.mix(data.get("CALLER"),data.get("REMOTE"));
            boolean partial=tracks.stream().anyMatch(t->!"READY".equals(t.state()));
            save(id,"MIX",pcm,partial);peaks(id,"MIX",pcm);
        }
        var result=list(id);
        if(result.size()==3&&result.stream().allMatch(t->"READY".equals(t.state())))
            db.update("UPDATE vl_probe_call SET recording='READY' WHERE id=?",id);
        return result;
    }
}
