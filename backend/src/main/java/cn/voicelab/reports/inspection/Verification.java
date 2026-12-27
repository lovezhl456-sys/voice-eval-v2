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
                String target,boolean imported,InspectionArchive.Entry proof,DeliveryIndex.Pair pair){}
    record Count(int planned,int done,int failed,int reused,int early,int verified,int expected,int reviewed,int correct,
                 int serious,int timed,Integer p95,long cost,int costUnknown,int annotated,int independent,int measured){}
    record Side(String job,String status,String mode,String rules,String path,String plan,String slot,
                Map<String,String> versions,List<Call> calls,Count count,int targetCount,String linked){}
    public record Dossier(Scope scope,String revision,Side current,Side baseline,int schema){}
    static boolean correct(InspectionArchive.Turn t){
        return Set.of("DIRECT","CLARIFY").contains(t.decision());
    }
    static Count count(List<Call> calls,boolean primary){
        var inputs=new HashSet<Integer>();
        int annotated=0,measured=0;
        int done=0,failed=0,reuse=0,early=0,checked=0,reviewed=0,correct=0,severe=0,expected=0,unknown=0;
        long cost=0;
        var delays=new ArrayList<Integer>();
        var charged=new HashSet<String>();
        for(var x:calls){
            var selected=primary?x.pair().a():x.pair().candidate();
            if(selected!=null&&selected.reading().input()!=null)inputs.add(selected.reading().input());
            if("DONE".equals(x.status()))done++;
            if("FAILED".equals(x.status()))failed++;
            if("EARLY".equals(x.result()))early++;
            if(x.imported())reuse++;
            if(x.proof()==null)continue;
            if(!x.proof().turns().isEmpty())checked++;
            if(charged.add(x.run())){cost+=x.proof().knownNanoUsd();unknown+=x.proof().costUnknown();}
            for(var t:x.proof().turns()){
                measured++;
                if(!t.required())continue;
                expected++;
                if(t.revision()>0)annotated++;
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
                delays.size(),p95,cost,unknown,annotated,inputs.size(),measured);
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
        require(primary||Boolean.TRUE.equals(report.get("paired")),"此批次没有所选的对照列");
        var index=new DeliveryIndex(db,report);
        var ids=new ArrayList<String>();
        for(Object item:rows){
            var row=(Reports.Row)item;var take=primary?row.a():row.b();
            if(take!=null&&Set.of("DONE","FAILED").contains(take.status()))ids.add(take.id());
        }
        var details=checks.collect(ids);
        for(Object item:rows){
            var row=(Reports.Row)item;
            var take=primary?row.a():row.b();
            var pair=index.pair(row,calls.size());
            if(take==null){
                calls.add(new Call(calls.size()+1,row.sample(),row.fingerprint(),row.round(),"","MISSING","","",false,null,pair));
                continue;
            }
            var proof=details.get(take.id());
            var source=primary?pair.a():pair.candidate();
            require(proof==null||source.source().equals(proof.source()),"引用来源与原始投递不一致");
            versions.put(take.target(),String.valueOf(((Map<?,?>)report.get("names")).get(take.target())));
            calls.add(new Call(calls.size()+1,row.sample(),row.fingerprint(),row.round(),take.id(),take.status(),
                    take.result()==null?"":take.result().verdict(),take.target(),source.reading().reused(),proof,pair));
        }
        require(!versions.isEmpty(),"此版本无可供核对的记录");
        return new Side(id,state,p.mode(),p.rules(),p.routeHash(),p.signature(),request.slot(),versions,calls,count(calls,primary),p.targets().size(),p.basis());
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
            require(prior.targetCount()==now.targetCount()&&prior.linked().isBlank()&&now.linked().isBlank(),"基线的版本数量或引用范围不兼容");
            require(now.mode().equals(prior.mode())&&now.rules()!=null&&now.rules().equals(prior.rules())&&
                    now.path()!=null&&now.path().equals(prior.path()),"须为同一线路和判据");
            var before=prior.calls().stream().map(c->List.of(c.sample(),c.fingerprint(),c.round())).toList();
            var after=now.calls().stream().map(c->List.of(c.sample(),c.fingerprint(),c.round())).toList();
            require(before.equals(after),"前后用例、顺序或遍次不一致");
            Integer older=db.queryForObject("SELECT COUNT(*) FROM vl_job a JOIN vl_job b ON b.id=? WHERE a.id=? AND a.created<b.created",
                    Integer.class,now.job(),prior.job());
            require(older!=null&&older==1,"基线须早于本次批次");
            // 两个平行补跑也可能来自同一个根。只核对这两条来源链，不能拿同版重试作独立基线。
            Integer shared=db.queryForObject("""
                WITH RECURSIVE chain(origin,id,parent) AS (
                    SELECT id,id,plan->>'$.selection.job' FROM vl_job WHERE id IN (?,?)
                    UNION DISTINCT
                    SELECT c.origin,j.id,j.plan->>'$.selection.job' FROM chain c JOIN vl_job j ON j.id=c.parent
                )
                SELECT COUNT(*) FROM chain a JOIN chain b ON a.id=b.id AND a.origin<>b.origin
                """,Integer.class,now.job(),prior.job());
            require(shared!=null&&shared==0,"同版补跑应查看首跑与补测，不能用作独立基线");
        }
        return new Dossier(request,Json.digest(Arrays.asList("review-evidence-v2",request,now,prior)),now,prior,2);
    }
    @Transactional(isolation=Isolation.REPEATABLE_READ)
    public Map<String,String> save(Save using){
        require(using!=null&&using.scope()!=null&&id(using.scope().job()),"请先预览证据");
        // 在建立一致性读视图之前，与要点、意见的追加共用样本锁，防止校验与落库间插入新修订。
        db.queryForList("""
            SELECT id FROM vl_sample WHERE id IN
             (SELECT sample_id FROM vl_run WHERE job_id IN (?,?)) ORDER BY id FOR UPDATE
            """,String.class,using.scope().job(),using.scope().baseline());
        var proof=preview(using.scope());
        if(!proof.revision().equals(using.revision()))throw new Problem(409,"报告或复核意见已变化，请重新预览");
        return Map.of("id",archive.save(KIND,using.title(),proof));
    }
    public JsonNode read(String id){require(id(id),"无效的快照编号");return archive.get(KIND,id);}
    public List<Map<String,Object>> list(String job,String slot,String candidate,String baseline,int offset,String anchor){
        require(offset>=0&&(anchor==null||id(anchor)),"无效的页码或快照定位");
        require(id(job),"无效的批次");
        boolean exact=slot!=null||candidate!=null||baseline!=null;
        if(exact)require(slot!=null&&candidate!=null&&baseline!=null&&candidate.matches("[B-E]")&&
                (slot.equals("A")||slot.equals(candidate))&&(baseline.isEmpty()||id(baseline)),"请提供完整的快照范围");
        String sql="""
            SELECT id,title,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%sZ') created,
                DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%s.%fZ') savedAt,payload->>'$.scope.slot' slot,
                payload->>'$.scope.job' job,payload->>'$.scope.candidate' candidate,
                payload->>'$.scope.baseline' baseline,payload->>'$.current.rules' rules,
                payload->>'$.current.targetCount' targetCount,payload->>'$.current.linked' linked,
                payload->>'$.current.calls[0].pair.a.version' versionA,
                payload->>'$.current.calls[0].pair.candidate.version' versionCandidate,
                payload->>'$.baseline.calls[0].pair.a.version' priorA,
                payload->>'$.baseline.calls[0].pair.candidate.version' priorCandidate,
                payload->>'$.revision' revision,payload->>'$.schema' evidenceSchema
            FROM vl_snapshot WHERE kind=? AND payload->>'$.scope.job'=?
            """;
        // 完整范围先过滤再限条数。只传 job 的旧调用仍按原有顺序返回本批记录。
        var args=new ArrayList<Object>(List.of(KIND,job));
        if(exact){
            sql+=" AND payload->>'$.scope.slot'=? AND payload->>'$.scope.candidate'=? AND payload->>'$.scope.baseline'=?";
            Collections.addAll(args,slot,candidate,baseline);
        }
        // 继续翻页时固定第一页的首条。其他标签新保存的记录不会把原列表挤到下一页。
        if(anchor!=null){
            sql+=" AND (vl_snapshot.created,vl_snapshot.id)<=(SELECT a.created,a.id FROM vl_snapshot a"
                    +" WHERE a.kind=? AND a.payload->>'$.scope.job'=? AND a.id=?)";
            Collections.addAll(args,KIND,job,anchor);
        }
        // created 展示字段只精确到秒，排序必须使用表内的毫秒时间。
        sql+=" ORDER BY vl_snapshot.created DESC,vl_snapshot.id DESC LIMIT 100 OFFSET ?";
        args.add(offset);
        return db.queryForList(sql,args.toArray());
    }

    public record Applicability(String status,String reason,Set<String> changes){}
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Applicability applicability(String id){
        var saved=read(id);
        if(saved.path("schema").asInt()!=2)return new Applicability("LEGACY","旧快照缺少完整的配对版本和复核修订，仅供回查",Set.of());
        var scope=Json.read(saved.path("scope").toString(),Scope.class);
        var changes=new LinkedHashSet<String>();
        try{
            var current=preview(scope);
            if(current.revision().equals(saved.path("revision").asText()))
                return new Applicability("CURRENT","与保存范围内的现有记录一致",Set.of());
            SnapshotChanges.compare(saved.path("current"),current.current(),"本次",changes);
            SnapshotChanges.compare(saved.path("baseline"),current.baseline(),"基线",changes);
            return new Applicability("STALE","保存后依据已变化，请重新预览",changes);
        }catch(Problem e){
            // 比较条件已不兼容时仍逐侧说明差异，不用新结果替换历史。
            for(String k:List.of("current","baseline")){
                if(!saved.path(k).isObject())continue;
                String name=k.equals("current")?"本次":"基线";
                try{SnapshotChanges.compare(saved.path(k),side(saved.path(k).path("job").asText(),scope),name,changes);}
                catch(Problem reason){changes.add(name+"不可核对。"+reason.getMessage());}
            }
            return new Applicability("UNAVAILABLE","无法重核保存范围。"+e.getMessage(),changes);
        }
    }
}
