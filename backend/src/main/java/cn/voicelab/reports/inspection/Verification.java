package cn.voicelab.reports.inspection;

import cn.voicelab.answers.inspection.InspectionArchive;
import cn.voicelab.common.*;
import cn.voicelab.jobs.Plan;
import cn.voicelab.reports.Reports;
import cn.voicelab.reports.Snapshots;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

/** 留存本次核对的证据。与既有正式验收快照分开，绝不据此关闭问题或修改放行结论。 */
@Service
public class Verification {
    static final String KIND="inspection";
    private final Reports reports;
    private final Snapshots archive;
    private final InspectionArchive checks;
    private final JdbcTemplate db;
    public Verification(Reports reports,Snapshots archive,InspectionArchive checks,JdbcTemplate db){
        this.reports=reports;this.archive=archive;this.checks=checks;this.db=db;
    }
    public record Scope(String job,String baseline,String candidate,String slot){}
    public record Save(Scope scope,String revision,String title){}
    record Call(int number,String sample,String fingerprint,int round,String run,String status,String result,
                String target,boolean imported,InspectionArchive.Entry proof){}
    record Count(int planned,int done,int failed,int reused,int early,int verified,int expected,int reviewed,int correct,
                 int serious,int timed,Integer p95,long cost,int costUnknown){}
    record Side(String job,String status,String mode,String rules,String path,String plan,String slot,
                Map<String,String> versions,List<Call> calls,Count count){}
    public record Dossier(Scope scope,String revision,Side current,Side baseline){}
    static boolean correct(InspectionArchive.Turn t){
        return Set.of("DIRECT","CLARIFY").contains(t.decision());
    }
    static Count count(List<Call> calls){
        int done=0,failed=0,reuse=0,early=0,checked=0,reviewed=0,correct=0,severe=0,expected=0,unknown=0;
        long cost=0;
        var delays=new ArrayList<Integer>();
        var charged=new HashSet<String>();
        for(var x:calls){
            if("DONE".equals(x.status()))done++;
            if("FAILED".equals(x.status()))failed++;
            if("EARLY".equals(x.result()))early++;
            if(x.imported())reuse++;
            if(x.proof()==null)continue;
            if(!x.proof().turns().isEmpty())checked++;
            if(charged.add(x.run())){cost+=x.proof().knownNanoUsd();unknown+=x.proof().costUnknown();}
            for(var t:x.proof().turns()){
                if(!t.required())continue;
                expected++;
                if(t.decision().isEmpty()||"UNKNOWN".equals(t.decision()))continue;
                reviewed++;
                if("OFF_TOPIC".equals(t.decision())||"NO_AUDIO".equals(t.decision())||
                        "NO".equals(t.ratings().get("grounding"))||"NO".equals(t.ratings().get("subject")))severe++;
                if(!correct(t))continue;
                correct++;
                if(t.uncertain()||t.endMs()==null||t.voiceMs()==null||t.voiceMs()<t.endMs()||t.usefulMs()==null||t.usefulMs()<t.voiceMs())continue;
                delays.add(t.usefulMs()-t.endMs());
            }
        }
        delays.sort(Comparator.naturalOrder());
        Integer p95=null;
        if(!delays.isEmpty()){
            double position=.95*(delays.size()-1);
            int lower=(int)position;
            p95=(int)Math.round(delays.get(lower)+(delays.get((int)Math.ceil(position))-delays.get(lower))*(position-lower));
        }
        return new Count(calls.size(),done,failed,reuse,early,checked,expected,reviewed,correct,severe,
                delays.size(),p95,cost,unknown);
    }
    static boolean id(String s){return s!=null&&s.matches("[a-f0-9-]{36}");}
    private Side side(String id,Scope request){
        var report=reports.report(id,request.candidate());
        Plan p=(Plan)report.get("plan");
        String state=(String)report.get("status");
        require(Set.of("COMPLETED","INTERRUPTED","FAILED","CANCELLED","PARTIAL").contains(state),
                "任务仍在执行或暂停。可查看进度，结束后才能冻结证据");
        require("FIXED".equals(p.scope()),"只支持固定题集");
        var calls=new ArrayList<Call>();
        var versions=new TreeMap<String,String>();
        List<?> rows=(List<?>)report.get("rows");
        boolean primary=request.slot().equals("A");
        var ids=new ArrayList<String>();
        for(Object item:rows){
            var row=(Reports.Row)item;var take=primary?row.a():row.b();
            if(take!=null&&Set.of("DONE","FAILED").contains(take.status()))ids.add(take.id());
        }
        var details=checks.collect(ids);
        for(Object item:rows){
            var row=(Reports.Row)item;
            var take=primary?row.a():row.b();
            if(take==null){
                calls.add(new Call(calls.size()+1,row.sample(),row.fingerprint(),row.round(),"","MISSING","","",false,null));
                continue;
            }
            var proof=details.get(take.id());
            versions.put(take.target(),String.valueOf(((Map<?,?>)report.get("names")).get(take.target())));
            calls.add(new Call(calls.size()+1,row.sample(),row.fingerprint(),row.round(),take.id(),take.status(),
                    take.result()==null?"":take.result().verdict(),take.target(),proof!=null&&!proof.source().equals(id),proof));
        }
        require(!versions.isEmpty(),"此版本无可供核对的记录");
        return new Side(id,state,p.mode(),p.rules(),p.routeHash(),p.signature(),request.slot(),versions,calls,count(calls));
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Dossier preview(Scope request){
        require(request!=null&&id(request.job())&&request.baseline()!=null&&
                (request.baseline().isEmpty()||id(request.baseline())&&!request.job().equals(request.baseline()))&&
                request.candidate()!=null&&request.candidate().matches("[B-E]")&&
                ("A".equals(request.slot())||request.candidate().equals(request.slot())),"请核对批次和版本范围");
        var now=side(request.job(),request);
        var prior=request.baseline().isEmpty()?null:side(request.baseline(),request);
        if(prior!=null){
            require(now.mode().equals(prior.mode())&&now.rules()!=null&&now.rules().equals(prior.rules())&&
                    now.path()!=null&&now.path().equals(prior.path()),"须为同一线路和判据");
            var before=prior.calls().stream().map(c->List.of(c.sample(),c.fingerprint(),c.round())).toList();
            var after=now.calls().stream().map(c->List.of(c.sample(),c.fingerprint(),c.round())).toList();
            require(before.equals(after),"前后用例、顺序或遍次不一致");
            Integer older=db.queryForObject("SELECT COUNT(*) FROM vl_job a JOIN vl_job b ON b.id=? WHERE a.id=? AND a.created<b.created",
                    Integer.class,now.job(),prior.job());
            require(older!=null&&older==1,"基线须早于本次批次");
        }
        return new Dossier(request,Json.digest(Arrays.asList("review-evidence-v1",request,now,prior)),now,prior);
    }
    @Transactional(isolation=Isolation.REPEATABLE_READ)
    public Map<String,String> save(Save using){
        var proof=preview(using.scope());
        if(!proof.revision().equals(using.revision()))throw new Problem(409,"报告或复核意见已变化，请重新预览");
        return Map.of("id",archive.save(KIND,using.title(),proof));
    }
    public JsonNode read(String id){require(id(id),"无效的快照编号");return archive.get(KIND,id);}
    public List<Map<String,Object>> list(String job){
        require(id(job),"无效的批次");
        return db.queryForList("""
            SELECT id,title,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%sZ') created,payload->>'$.scope.slot' slot
            FROM vl_snapshot WHERE kind=? AND payload->>'$.scope.job'=? ORDER BY created DESC,id DESC LIMIT 100
            """,KIND,job);
    }
}
