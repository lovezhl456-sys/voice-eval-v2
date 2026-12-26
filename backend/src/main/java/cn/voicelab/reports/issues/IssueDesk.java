package cn.voicelab.reports.issues;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.reports.BatchSource.Line;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.reports.issues.IssueHistory.*;
import static cn.voicelab.reports.issues.IssueEvidence.*;
import static cn.voicelab.common.Problem.require;

@Service
public class IssueDesk {
    private final JdbcTemplate db;
    private final IssueRepository evidence;
    IssueDesk(JdbcTemplate db,IssueRepository evidence){this.db=db;this.evidence=evidence;}

    public record Request(List<Line> lines,List<String> runs,boolean compact){}
    private List<Log> log(){
        return db.query("""
            SELECT seq,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%s.%fZ'),payload
            FROM vl_issue_event ORDER BY seq
            """,(rs,n)->new Log(rs.getLong(1),rs.getString(2),Json.read(rs.getString(3),Event.class)));
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Object board(Request request){
        require(request!=null,"请指定统计范围");
        var rows=evidence.read(request.lines(),request.runs(),true);
        var index=new HashMap<String,Run>();
        int originals=0,affected=0,references=0;
        for(Run r:rows){
            index.put(r.id(),r);
            if(!r.fresh())references++;
            else if(r.recorded()){
                originals++;
                if(!r.symptoms().isEmpty())affected++;
            }
        }
        var groups=IssueClusters.collect(rows);
        var cards=rows.isEmpty()?List.<View>of():new IssueHistory(log()).cases.values().stream()
            .filter(c->c.links.keySet().stream().anyMatch(index::containsKey))
            .map(Case::view).toList();
        Map<String,Object> out=new LinkedHashMap<>();
        out.put("groups",groups);out.put("cards",cards);
        out.put("relapses",IssueClusters.relapses(groups,index,cards));
        out.put("originals",originals);out.put("affected",affected);out.put("references",references);
        if(request.compact())IssuePayload.put(out,rows);else out.put("runs",rows);
        return out;
    }

    // 先锁定专属写入序列，再核对双方版本和唯一请求号。只在短事务内读证据和追加记录。
    @Transactional
    public Object append(Event event){
        require(event!=null&&event.requestId()!=null&&event.requestId().matches("[a-zA-Z0-9_-]{12,64}"),"请求号无效");
        db.queryForObject("SELECT id FROM vl_issue_guard WHERE id=1 FOR UPDATE",Integer.class);
        String hash=Json.digest(event);
        var done=db.query("SELECT request_hash FROM vl_issue_event WHERE request_id=?",
            (rs,n)->rs.getString(1),event.requestId());
        if(!done.isEmpty()){
            if(!hash.equals(done.getFirst()))throw new Problem(409,"请求号已用于另一项变更");
            return Map.of("saved",true,"duplicate",true);
        }
        // 新建问题的唯一标识就是请求号。已在串行锁内检查唯一性，无需回放其他问题。
        boolean opening="OPEN".equals(event.action());
        var history=new IssueHistory(opening?List.of():log());
        var ids=new HashSet<String>();
        ids.add(event.run());
        Case card=history.cases.get(event.issue()),other=history.cases.get(event.other());
        if(card!=null&&"VERIFY".equals(event.action())){
            ids.addAll(card.links.keySet());
            String previous=card.checks.get(event.source());
            if(previous!=null)ids.add(previous);
        }
        if(card!=null&&"LINK".equals(event.action()))ids.add(card.links.keySet().iterator().next());
        if(other!=null&&"MERGE".equals(event.action()))ids.add(other.links.keySet().iterator().next());
        var index=new HashMap<String,Run>();
        for(Run r:evidence.read(null,ids,false))index.put(r.id(),r);
        history.validate(event,index);
        db.update("INSERT INTO vl_issue_event(request_id,request_hash,run_id,payload) VALUES(?,?,?,?)",
            event.requestId(),hash,event.run(),Json.write(event));
        return Map.of("saved",true,"duplicate",false);
    }
}
