package cn.voicelab.jobs.probe;

import cn.voicelab.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.evaluation.fixed.FixedPlayback.*;
import static cn.voicelab.jobs.probe.ProbeQueue.Work;

@Repository
public class ProbeArchive {
    private final JdbcTemplate db;
    public ProbeArchive(JdbcTemplate db){this.db=db;}
    @Transactional public void update(Work w,Progress p,List<Signal> events){
        if(p.dialMs()==null)return;
        int seq=db.queryForObject("SELECT event_seq FROM vl_probe_call WHERE id=? FOR UPDATE",Integer.class,w.callId());
        if(seq==0){
            db.update("UPDATE vl_probe_intent SET state='SENT',dial_ms=? WHERE id=?",p.dialMs(),w.intentId());
            db.update("UPDATE vl_probe_trigger SET state='RUNNING' WHERE id=?",w.requestId());
        }
        for(var event:events){
            db.update("INSERT INTO vl_probe_event(call_id,seq,at_ms,frame_no,kind,data) VALUES(?,?,?,?,?,?)",
                    w.callId(),++seq,event.atMs(),event.frame(),event.kind(),Json.write(event));
        }
        db.update("""
            UPDATE vl_probe_call SET dial_ms=?,connected_ms=?,sent=?,updated_ms=GREATEST(updated_ms+1,?),progress=?,event_seq=?,result=?,
            delivery=IF(? > 0,'PLAYING','NOT_STARTED')
            WHERE id=? AND ended_ms IS NULL
            """,p.dialMs(),p.connectedMs(),p.sent(),p.updatedMs(),Json.write(p),seq,p.phase(),p.sent(),w.callId());
        ProbeChanges.advance(db);
    }
    @Transactional public void finish(Work w,Result result){
        db.update("""
            UPDATE vl_probe_call SET ended_ms=?,result=?,delivery=?,observation=?,notice=?,detail=?,timing_summary=?,updated_ms=GREATEST(updated_ms+1,?)
            WHERE id=? AND ended_ms IS NULL
            """,result.endedMs(),result.result(),result.delivery(),result.observation(),result.notice(),
                Json.write(result.report()),Json.write(ProbeTiming.capture(result.report().timing())),
                System.currentTimeMillis(),w.callId());
        db.update("UPDATE vl_probe_trigger SET state='ARCHIVING' WHERE id=?",w.requestId());
        ProbeChanges.advance(db);
    }
    @Transactional public void ready(Work w,String recording){
        db.update("UPDATE vl_probe_call SET recording=?,updated_ms=GREATEST(updated_ms+1,?) WHERE id=?",recording,System.currentTimeMillis(),w.callId());
        db.update("UPDATE vl_probe_trigger SET state='DONE',reason='' WHERE id=?",w.requestId());
        ProbeChanges.advance(db);
    }
}
