package cn.voicelab.jobs.probe;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.*;
import cn.voicelab.evaluation.fixed.FixedPlayback.Signal;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

import static cn.voicelab.common.Problem.require;
import static cn.voicelab.jobs.probe.ProbeTracks.Track;

/** 索引保存最初封存的指纹和可用范围。列表与状态更新只读索引，单通原件核验另行读取 WAV。 */
final class TrackStore {
    private final JdbcTemplate db;
    TrackStore(JdbcTemplate db){this.db=db;}

    private static final String TRACKS="""
        FROM vl_probe_track_index i LEFT JOIN vl_probe_track t
          ON i.call_id=t.call_id AND i.role_name=t.role_name WHERE i.call_id=?
        """;

    static boolean audible(String state){return "READY".equals(state)||"PARTIAL".equals(state);}

    List<Track> list(String id){
        return db.query("""
            SELECT i.role_name,COALESCE(t.state,'MISSING'),i.samples,i.digest,i.ready_ms,t.peaks,i.issue,i.checked_ms
            """+TRACKS+" ORDER BY i.role_name",(r,n)->{
            String state=r.getString(2),issue=r.getString(7);
            String peaks=audible(state)?r.getString(6):null;
            if(state.equals("MISSING")&&issue.isEmpty())issue="录音行缺失，请核对原件";
            return new Track(r.getString(1),state,r.getInt(3),r.getString(4),(Long)r.getObject(5),
                    waveform(peaks,r.getInt(3)),issue,(Long)r.getObject(8));
        },id);
    }

    private static int span(int samples){return Math.max(320,Math.ceilDiv(samples,900));}

    // 峰值损坏时同样提示重建。全零波形是有效的静音证据，空数组则没有可绘制的数据。
    static List<Integer> waveform(String json,int samples){
        if(samples<=0||json==null||json.isBlank()||json.length()>8192)return List.of();
        try{
            var bins=Json.parse(json);
            if(!bins.isArray()||bins.size()!=Math.ceilDiv(samples,span(samples)))return List.of();
            var result=new ArrayList<Integer>(bins.size());
            for(var peak:bins){
                if(!peak.isIntegralNumber()||!peak.canConvertToInt()||peak.intValue()<0||peak.intValue()>32768)
                    return List.of();
                result.add(peak.intValue());
            }
            return result;
        }catch(Problem invalid){return List.of();}
    }

    record Stored(String role,String grade,int samples,String digest,Long ready,String issue,
                  String state,String storedHash,int storedSamples,byte[] wav) {
        boolean missingRow(){return state==null;}
    }

    Stored load(String id,String role){
        var rows=db.query("""
            SELECT i.role_name,i.original_state,i.samples,i.digest,i.ready_ms,i.issue,t.state,t.digest,t.samples,t.wav
            """+TRACKS+" AND i.role_name=? FOR UPDATE",(r,n)->new Stored(r.getString(1),r.getString(2),
                r.getInt(3),r.getString(4),(Long)r.getObject(5),r.getString(6),r.getString(7),r.getString(8),
                r.getInt(9),r.getBytes(10)),id,role);
        return rows.isEmpty()?null:rows.getFirst();
    }

    void save(String id,String role,short[] pcm,boolean partial){
        require(pcm.length>0,"空音轨不能归档");
        byte[] wav=Audio.wav(pcm);
        String hash=Json.hash(wav),state=partial?"PARTIAL":"READY";
        require(Audio.annotationTrack(wav).length==pcm.length,"录音长度核对失败");
        long now=System.currentTimeMillis();
        db.update("""
            INSERT INTO vl_probe_track_index(call_id,role_name,original_state,samples,digest,ready_ms)
            VALUES(?,?,?,?,?,?)
            """,id,role,state,pcm.length,hash,now);
        insert(id,role,state,pcm.length,hash,now,wav);
    }

    private void insert(String id,String role,String state,int samples,String hash,Long ready,byte[] wav){
        db.update("""
            INSERT INTO vl_probe_track(call_id,role_name,state,samples,digest,ready_ms,wav)
            VALUES(?,?,?,?,?,?,?)
            """,id,role,state,samples,hash,ready,wav);
    }

    void peaks(String id,String role,short[] pcm){
        int span=span(pcm.length);
        var bins=new ArrayList<Integer>();
        for(int i=0;i<pcm.length;i+=span){
            int max=0;
            for(int j=i;j<Math.min(i+span,pcm.length);j++)max=Math.max(max,Math.abs((int)pcm[j]));
            bins.add(max);
        }
        db.update("UPDATE vl_probe_track SET peaks=? WHERE call_id=? AND role_name=?",Json.write(bins),id,role);
    }

    // 只有派生混音允许重写内容。即便能解码，摘要或长度不一致也不能替换最初的证据。
    void recoverMix(String id,Stored old,short[] pcm,boolean partial){
        if(old==null)save(id,"MIX",pcm,partial);
        else{
            byte[] wav=Audio.wav(pcm);
            require(old.role().equals("MIX")&&old.samples()==pcm.length&&Json.hash(wav).equals(old.digest()),
                    "重建混音与封存摘要不符，已保留原件");
            if(old.missingRow())insert(id,"MIX",old.grade(),old.samples(),old.digest(),old.ready(),wav);
            else db.update("""
                UPDATE vl_probe_track SET state=?,wav=?,samples=?,digest=?,ready_ms=?
                WHERE call_id=? AND role_name='MIX'
                """,old.grade(),wav,old.samples(),old.digest(),old.ready(),id);
            db.update("UPDATE vl_probe_track_index SET issue='',checked_ms=? WHERE call_id=? AND role_name='MIX'",
                    System.currentTimeMillis(),id);
        }
        peaks(id,"MIX",pcm);
        event(id,"MIX_REBUILT","已用两条实录重建合听");
    }

    boolean archived(String id){
        return !db.queryForList("""
            SELECT id FROM vl_probe_call WHERE id=? AND ended_ms IS NOT NULL
            AND recording NOT IN ('PENDING','NONE')
            """,String.class,id).isEmpty();
    }

    String lock(String id){
        var rows=db.queryForList("SELECT recording FROM vl_probe_call WHERE id=? FOR UPDATE",String.class,id);
        if(rows.isEmpty())throw new Problem(404,"未找到该通拨测");
        return rows.getFirst();
    }

    void mark(String id,Stored track,String state,String reason){
        if(Objects.equals(track.issue(),reason)&&(track.missingRow()||state.equals(track.state())))return;
        db.update("UPDATE vl_probe_track SET state=? WHERE call_id=? AND role_name=?",state,id,track.role());
        db.update("UPDATE vl_probe_track_index SET issue=?,checked_ms=? WHERE call_id=? AND role_name=?",
                reason,System.currentTimeMillis(),id,track.role());
        String description=track.role()+" · "+(reason.isEmpty()?"原件复核通过":reason);
        event(id,reason.isEmpty()?"TRACK_RESTORED":"TRACK_UNAVAILABLE",description);
    }

    void event(String id,String kind,String reason){
        long now=System.currentTimeMillis();
        int seq=db.queryForObject("SELECT event_seq FROM vl_probe_call WHERE id=? FOR UPDATE",Integer.class,id)+1;
        db.update("INSERT INTO vl_probe_event(call_id,seq,at_ms,kind,data) VALUES(?,?,?,?,?)",
                id,seq,now,kind,Json.write(new Signal(kind,reason,now,null,null)));
        db.update("UPDATE vl_probe_call SET event_seq=? WHERE id=?",seq,id);
    }

    void refresh(String id){
        String state=ProbeTracks.recording(list(id));
        db.update("""
            UPDATE vl_probe_call SET recording=IF(recording='PENDING',recording,?),
            updated_ms=GREATEST(updated_ms+1,?) WHERE id=?
            """,state,System.currentTimeMillis(),id);
        ProbeChanges.advance(db);
    }
}
