package cn.voicelab.reports.issues;

import cn.voicelab.common.Json;
import cn.voicelab.library.InputIdentity;
import cn.voicelab.library.Sample;
import cn.voicelab.reports.BatchSource.Line;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

import static cn.voicelab.reports.issues.IssueEvidence.*;

/** 分段读取终态固定任务的原始记录。样本数据在请求范围内复用，不跨事务缓存。 */
@Component
final class IssueRepository {
    private static final int MAX_ROWS=60000;
    private static final int CHUNK=2000;
    private final JdbcTemplate db;
    IssueRepository(JdbcTemplate db){this.db=db;}

    // 清单按实际结束时间有序。两个版本同批完成时，两者不互为验证。
    private static final String SELECT="""
        SELECT r.id,r.job_id,j.title,j.status job_state,j.mode,j.basis,
          DATE_FORMAT(COALESCE(j.ended,j.created),'%Y-%m-%dT%H:%i:%s.%fZ') collected,
          j.plan->>'$.routeHash' route_hash,j.plan->>'$.rules' rules,
          r.slot,r.sample_id,r.round_no,r.status,r.reused_id,t.name,t.kind,t.revision,
          r.ordinal_no,
          r.result->>'$.verdict' verdict,r.result->>'$.matched' matched,
          IF(r.result->>'$.verdict'='SILENT',r.result->'$.events',NULL) evidence_events,
          JSON_LENGTH(r.result,'$.turns') turns, a.duration_ms,
          (SELECT v.verdict FROM vl_review v WHERE v.run_id=r.id ORDER BY v.id DESC LIMIT 1) quick,
          (SELECT v.decision FROM vl_answer_review v WHERE v.run_id=r.id ORDER BY v.version DESC LIMIT 1) reviewed
        FROM vl_job j JOIN vl_run r ON r.job_id=j.id
        JOIN vl_target t ON t.id=r.target_id LEFT JOIN vl_audio a ON a.id=r.mixed
        WHERE j.scope='FIXED' AND j.status IN ('COMPLETED','PARTIAL','INTERRUPTED','FAILED','CANCELLED')
        """;

    private static String value(String raw,String fallback){
        return raw==null||raw.isBlank()||"null".equals(raw)?fallback:raw;
    }
    // 样本版本和实际输入键可在一次查询内复用。不同线路或接入方式仍重新计算。
    private record Original(String title,Integer originalNo,String scene,String action,Sample.Spec spec){}
    private record Delivery(String sample,String mode,String kind){}
    private record Raw(String id,String job,String title,String jobState,String at,int ordinal,
                       String family,String kind,String mode,String route,String rules,String slot,String version,
                       String sample,int round,String status,String verdict,Boolean matched,int duration,int turns,
                       Mark mark,String reference,String basis){
        Run row(Original s,Map<Delivery,String> inputs){
            Scope scope=new Scope(family,kind,mode,route,rules,s.scene+s.action);
            String input=inputs.computeIfAbsent(new Delivery(sample,mode,kind),
                    key->InputIdentity.key(s.spec,s.scene,mode,kind));
            Integer cue=mark.cue()!=null&&mark.cue()>=0&&mark.cue()<duration?mark.cue():null;
            return new Run(id,job,title,jobState,at,slot,version,scope,sample,s.title,s.originalNo,round,input,
                    status,verdict,matched,duration,turns,cue,mark.symptoms(),reference,basis);
        }
    }

    private static String marks(int n){return String.join(",",Collections.nCopies(n,"?"));}
    private Map<String,Original> samples(Collection<Raw> rows){
        var ids=rows.stream().map(Raw::sample).distinct().toList();
        var result=new HashMap<String,Original>();
        for(int start=0;start<ids.size();start+=CHUNK){
            var batch=ids.subList(start,Math.min(ids.size(),start+CHUNK));
            db.query("SELECT id,title,original_no,mode,spec FROM vl_sample WHERE id IN ("+marks(batch.size())+")",r->{
                var spec=Json.read(r.getString("spec"),Sample.Spec.class);
                String action="";
                if(spec.rule()!=null&&spec.rule().contains("\"labelEvent\""))
                    action=Json.parse(spec.rule()).path("labelEvent").path("action").asText("");
                result.put(r.getString("id"),new Original(r.getString("title"),(Integer)r.getObject("original_no"),
                        r.getString("mode"),action.isEmpty()?"":"/"+action,spec));
            },batch.toArray());
        }
        return result;
    }

    List<Run> read(List<Line> lines,Collection<String> ids,boolean includeReferences){
        List<String> args=new ArrayList<>();
        String where=versionFilter(lines,args);
        List<Raw> rows=ids==null?query(where,args):selectedRows(where,args,ids,includeReferences);
        var originals=samples(rows);
        var inputs=new HashMap<Delivery,String>();
        return rows.stream().map(r->r.row(originals.get(r.sample),inputs)).toList();
    }

    private static String versionFilter(List<Line> lines,List<String> args){
        if(lines==null||lines.isEmpty())return "";
        require(lines.size()<=100&&new HashSet<>(lines).size()==lines.size(),"请选择至多 100 个不同版本");
        for(Line line:lines){
            require(line!=null&&line.job()!=null&&line.job().length()<=36&&line.slot()!=null&&line.slot().matches("[A-E]"),
                    "版本格式有误");
            args.add(line.job());
            args.add(line.slot());
        }
        return " AND (r.job_id,r.slot) IN ("+String.join(",",Collections.nCopies(lines.size(),"(?,?)"))+")";
    }

    private List<Raw> selectedRows(String where,List<String> args,Collection<String> ids,boolean includeReferences){
        require(ids.size()<=MAX_ROWS&&ids.stream().allMatch(id->id!=null&&!id.isBlank()&&id.length()<=36),"题次标识无效或所选题次过多");
        if(ids.isEmpty())return List.of();
        // 前端趋势矩阵保留原通话编号，同一编号可能指向本轮引用。先用两列索引限选，再核对精确编号。
        var wanted=new HashSet<>(ids);
        var list=List.copyOf(wanted);
        var unique=new LinkedHashMap<String,Raw>();
        for(int start=0;start<list.size();start+=CHUNK){
            var batch=list.subList(start,Math.min(list.size(),start+CHUNK));
            String params="("+marks(batch.size())+")";
            var values=new ArrayList<>(args);
            values.addAll(batch);
            if(includeReferences)values.addAll(batch);
            String selection=" AND (r.id IN "+params+(includeReferences?" OR r.reused_id IN "+params:"")+")";
            for(Raw row:query(where+selection,values)){
                if(wanted.contains(row.id)||includeReferences&&wanted.contains(row.reference))
                    unique.put(row.id,row);
            }
            require(unique.size()<=MAX_ROWS,"范围超过 60,000 题次，请收窄范围后查看");
        }
        var rows=new ArrayList<>(unique.values());
        if(list.size()>CHUNK)rows.sort(Comparator.comparing(Raw::at).thenComparing(Raw::job).thenComparingInt(Raw::ordinal));
        return rows;
    }

    private List<Raw> query(String where,List<String> args){
        return db.query(SELECT+where+" ORDER BY collected,j.id,r.ordinal_no LIMIT 60001",(r,i)->{
            require(i<MAX_ROWS,"范围超过 60,000 题次，请从版本趋势收窄范围后查看");
            String job=r.getString("job_id");
            String verdict=value(r.getString("verdict"),"NONE"),status=r.getString("status");
            Boolean matched=switch(value(r.getString("matched"),"")){case "true"->true;case "false"->false;default->null;};
            boolean review=Set.of("ISSUE","UNSURE","FAIL").contains(value(r.getString("quick"),""))||
                    Set.of("OFF_TOPIC","PARTIAL","CHECK_TASK").contains(value(r.getString("reviewed"),""));
            var marks=symptoms(status,verdict,matched,r.getString("evidence_events"),review);
            return new Raw(r.getString("id"),job,r.getString("title"),r.getString("job_state"),
                    r.getString("collected"),r.getInt("ordinal_no"),r.getString("name"),r.getString("kind"),r.getString("mode"),
                    value(r.getString("route_hash"),"未知-"+job),value(r.getString("rules"),"未知"),
                    r.getString("slot"),r.getString("revision"),r.getString("sample_id"),r.getInt("round_no"),
                    status,verdict,matched,r.getInt("duration_ms"),Math.max(1,r.getInt("turns")),marks,
                    r.getString("reused_id"),r.getString("basis"));
        },args.toArray());
    }
}
