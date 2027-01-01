package cn.voicelab.reports.probe;

import cn.voicelab.common.*;
import cn.voicelab.jobs.probe.*;
import cn.voicelab.library.probe.ProbeFlows;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.reports.probe.CallScope.*;

/** 列表、计数与下载共用筛选和口径。快照上界用递增键，时间相同按通话号排序。 */
@Service
public class ProbeRecords {
    private final JdbcTemplate db;
    private final ProbeTracks tracks;
    private final ProbeFlows flows;
    public ProbeRecords(JdbcTemplate db,ProbeTracks tracks,ProbeFlows flows){
        this.db=db;this.tracks=tracks;this.flows=flows;
    }
    public record Row(String id,String requestId,String planId,String sourceId,String kind,String targetId,int targetRevision,
                      String name,String uri,String flowId,int flowRevision,String title,String codec,long dueMs,long startedMs,
                      Long dialMs,Long connectedMs,Long endedMs,String result,String delivery,String observation,String recording,
                      int sent,int total,String notice,long updatedMs,int eventSeq,ProbeTiming timing) {}
    public record Totals(int total,int dialed,int connected,int active,int unknown,int mediaEnded,int complete,int attention) {}
    public record Page(List<Row> rows,Totals totals,long upper,String next,String previous,int offset,boolean newer,String scope,String definition,long revision) {}
    public record Detail(Row call,ProbePolicy.Binding binding,ProbeFlows.Version flow,Object progress,Object report,
                         List<ProbeTracks.Track> tracks) {}
    public record Event(int seq,Object signal) {}
    // 下载只允许白名单字段。全量下载在同一只读事务内按展示顺序读取，避免跨请求更换口径。
    public record ExportRow(String id,String requestId,String planId,String kind,String targetId,int targetRevision,
                            String flowId,int flowRevision,String codec,long dueMs,Long dialMs,Long connectedMs,
                            Long endedMs,String result,String delivery,String observation,String recording,int sent,int total,
                            Long dialLagMs,Integer unsent,ProbeTiming timing) {
        ExportRow(Row r){
            this(r.id(),r.requestId(),r.planId(),r.kind(),r.targetId(),r.targetRevision(),r.flowId(),r.flowRevision(),
                r.codec(),r.dueMs(),r.dialMs(),r.connectedMs(),r.endedMs(),r.result(),r.delivery(),r.observation(),
                r.recording(),r.sent(),r.total(),r.dialMs()==null?null:r.dialMs()-r.dueMs(),
                r.endedMs()==null||"UNKNOWN".equals(r.delivery())||"INTERRUPTED".equals(r.result())?null:r.total()-r.sent(),r.timing());
        }
    }
    public record Download(String definition,Totals totals,List<ExportRow> calls,String next) {}
    public record Window(long revision,long latest,Page page,Detail detail,Download download) {}
    private static final String COLUMNS="""
        id,request_id,plan_id,source_id,kind,target_id,target_rev,target_name,uri,flow_id,flow_rev,title,codec,
        due_ms,started_ms,dial_ms,connected_ms,ended_ms,result,delivery,observation,recording,sent,total,notice,updated_ms,event_seq,
        timing_summary,
        """+LegacyTiming.PROJECTION+" AS legacy_timing";
    private static Row row(ResultSet r,int n)throws SQLException{
        String summary=r.getString("timing_summary");
        String legacy=r.getString("legacy_timing");
        ProbeTiming timing=null;
        if(summary!=null)timing=Json.read(summary,ProbeTiming.class);
        else if(legacy!=null||"LATE".equals(r.getString("delivery"))){
            timing=LegacyTiming.read(Json.parse(legacy==null?"{}":legacy),r.getString("delivery"),
                    r.getInt("sent"),r.getInt("total"),r.getString("notice"));
        }
        return new Row(r.getString(1),r.getString(2),r.getString(3),r.getString(4),r.getString(5),r.getString(6),
                r.getInt(7),r.getString(8),r.getString(9),r.getString(10),r.getInt(11),r.getString(12),r.getString(13),
                r.getLong(14),r.getLong(15),(Long)r.getObject(16),(Long)r.getObject(17),(Long)r.getObject(18),r.getString(19),
                r.getString(20),r.getString(21),r.getString(22),r.getInt(23),r.getInt(24),r.getString(25),r.getLong(26),r.getInt(27),timing);
    }
    public long upper(){return db.queryForObject("SELECT COALESCE(MAX(seq),0) FROM vl_probe_call",Long.class);}
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ) public Page search(Map<String,String> input){
        long latest=upper();
        CallScope range=CallScope.parse(input,latest);
        var where=new StringBuilder(range.where());
        var args=new ArrayList<>(range.args());
        String scope=range.scope(),cursor=range.cursor(),locate=range.locate();
        int limit=range.limit();
        long bound=range.bound();
        var stats=db.queryForObject("""
            SELECT COUNT(*),COUNT(dial_ms),COUNT(connected_ms),SUM(ended_ms IS NULL),SUM(result='UNKNOWN'),
            SUM(ended_ms IS NOT NULL AND sent>0),SUM(ended_ms IS NOT NULL AND delivery='COMPLETE'),SUM(
            """+ATTENTION+")"+where,(r,n)->new Totals(r.getInt(1),r.getInt(2),r.getInt(3),r.getInt(4),r.getInt(5),
                r.getInt(6),r.getInt(7),r.getInt(8)),args.toArray());
        // 主动刷新时按原通话号找到所在页。普通前后翻页沿用限定范围的双向游标。
        int offset=Math.min(range.fallback(),Math.max(0,stats.total()-1))/limit*limit;
        boolean reverse=false;
        if(locate!=null){
            var mark=new ArrayList<>(args);mark.add(locate);
            var times=db.queryForList("SELECT started_ms"+where+" AND id=?",Long.class,mark.toArray());
            if(!times.isEmpty()){
                var rank=new ArrayList<>(args);rank.add(times.getFirst());rank.add(times.getFirst());rank.add(locate);
                int index=db.queryForObject("SELECT COUNT(*)"+where+" AND (started_ms>? OR (started_ms=? AND id>?))",
                    Integer.class,rank.toArray());
                offset=index/limit*limit;
            }
        }else if(cursor!=null){
            String[] parts=cursor.split("\\.");
            require(parts.length==5&&scope.equals(parts[0])&&Set.of("prev","next").contains(parts[4]),
                    "游标与当前筛选已不匹配，请刷新");
            reverse=parts[4].equals("prev");
            offset=(int)Math.min(Integer.MAX_VALUE,number(parts[3]));
            String op=reverse?">":"<";
            long ms=number(parts[1]);
            where.append(" AND (started_ms"+op+"? OR (started_ms=? AND id"+op+"?))");
            args.add(ms);args.add(ms);args.add(parts[2]);
        }
        String order=reverse?" ORDER BY started_ms,id":" ORDER BY started_ms DESC,id DESC";
        args.add(limit+1);args.add(cursor==null?offset:0);
        var rows=db.query("SELECT "+COLUMNS+where+order+" LIMIT ? OFFSET ?",ProbeRecords::row,args.toArray());
        boolean extra=rows.size()>limit;
        if(extra)rows.removeLast();
        if(reverse)Collections.reverse(rows);
        String next=null,previous=null;
        if(!rows.isEmpty()){
            if(reverse||extra)next=cursor(scope,rows.getLast(),offset+rows.size(),"next");
            if(reverse?extra:offset>0)previous=cursor(scope,rows.getFirst(),Math.max(0,offset-limit),"prev");
        }
        return new Page(rows,stats,bound,next,previous,offset,latest>bound,scope,DEFINITION,ProbeChanges.current(db));
    }
    private static String cursor(String scope,Row edge,int offset,String direction){
        return String.join(".",scope,Long.toString(edge.startedMs()),edge.id(),Integer.toString(offset),direction);
    }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ) public Detail detail(String id){
        var rows=db.query("SELECT "+COLUMNS+",progress,detail FROM vl_probe_call WHERE id=?",(r,n)->{
            var call=row(r,n);
            var binding=db.queryForObject("SELECT binding FROM vl_probe_trigger WHERE id=?",String.class,call.requestId());
            String progress=r.getString("progress"),report=r.getString("detail");
            return new Detail(call,Json.read(binding,ProbePolicy.Binding.class),flows.get(call.flowId(),call.flowRevision()),
                    progress==null?null:Json.parse(progress),report==null?null:Json.parse(report),tracks.list(id));
        },id);
        if(rows.isEmpty())throw new Problem(404,"未找到该通拨测");
        return rows.getFirst();
    }
    public long stamp(String id){
        var rows=db.queryForList("SELECT updated_ms FROM vl_probe_call WHERE id=?",Long.class,id);
        if(rows.isEmpty())throw new Problem(404,"未找到该通拨测");
        return rows.getFirst();
    }
    public List<Event> events(String id,int after){
        require(after>=0,"事件序号无效");
        return db.query("SELECT seq,data FROM vl_probe_event WHERE call_id=? AND seq>? ORDER BY seq LIMIT 400",
                (r,n)->new Event(r.getInt(1),Json.parse(r.getString(2))),id,after);
    }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ) public Download download(Map<String,String> input){
        var p=search(input);
        return new Download(DEFINITION,p.totals(),p.rows().stream().map(ExportRow::new).toList(),p.next());
    }

    private Download collect(Map<String,String> input,Page page){
        var range=CallScope.parse(input,page.upper());
        var calls=db.query("SELECT "+COLUMNS+range.where()+" ORDER BY started_ms DESC,id DESC",
            (r,n)->new ExportRow(row(r,n)),range.args().toArray());
        require(calls.size()==page.totals().total(),"记录范围有变化，请再次下载");
        return new Download(DEFINITION,page.totals(),calls,null);
    }

    /** 同一个快照内读取列表、统计、所选详情和可选的脱敏结果。无变化时仅读两个索引值。 */
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Window window(Map<String,String> input){
        var params=new HashMap<>(input);
        String watch=params.remove("watch"),known=params.remove("known");
        boolean collect="1".equals(params.remove("collect")),pinned="1".equals(params.remove("pinned"));
        long revision=ProbeChanges.current(db),latest=upper();
        if(!collect&&watch!=null&&number(watch)==revision)
            return new Window(revision,latest,null,null,null);
        var page=search(params);
        String focus=params.get("locate");
        Row selected=page.rows().stream().filter(r->r.id().equals(focus)).findFirst().orElse(null);
        // 未变的终态不重读流程、时序和轨道索引。其他通话变化不能中断原有播放。
        var current=selected==null||(!"PENDING".equals(selected.recording())&&
                Long.toString(selected.updatedMs()).equals(known))?null:detail(selected.id());
        // 播放中的一通可能因录音状态变化移出当前筛选。仍需撤下已失效的声道，不能把它带回统计或下载。
        if(selected==null&&pinned&&focus!=null&&!focus.isBlank()){
            var stamps=db.queryForList("SELECT updated_ms FROM vl_probe_call WHERE id=? AND seq<=?",
                    Long.class,focus,page.upper());
            if(!stamps.isEmpty()&&!Long.toString(stamps.getFirst()).equals(known))current=detail(focus);
        }
        return new Window(revision,latest,page,current,collect?collect(params,page):null);
    }
}
