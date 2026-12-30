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
import static cn.voicelab.common.Problem.require;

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
                      int sent,int total,String notice,long updatedMs,int eventSeq) {}
    public record Totals(int total,int dialed,int connected,int active,int unknown,int mediaEnded,int complete,int attention) {}
    public record Page(List<Row> rows,Totals totals,long upper,String next,String previous,int offset,boolean newer,String scope,String definition) {}
    public record Detail(Row call,ProbePolicy.Binding binding,ProbeFlows.Version flow,Object progress,Object report,
                         List<ProbeTracks.Track> tracks) {}
    public record Event(int seq,Object signal) {}
    public record Download(String definition,Totals totals,List<Map<String,Object>> calls,String next) {}
    private static final String COLUMNS="""
        id,request_id,plan_id,source_id,kind,target_id,target_rev,target_name,uri,flow_id,flow_rev,title,codec,
        due_ms,started_ms,dial_ms,connected_ms,ended_ms,result,delivery,observation,recording,sent,total,notice,updated_ms,event_seq
        """;
    private static final String ATTENTION="(ended_ms IS NOT NULL AND (delivery<>'COMPLETE' OR observation<>'VOICE' OR recording<>'READY' OR notice<>''))";
    private static final String DEFINITION="probe-v1 · 接通含 2xx 协商失败，在途另列。完整送帧按媒体已终结通话统计。跳过与未发出见运行日志。";
    private static final Map<String,String> FILTERS=Map.ofEntries(
        Map.entry("id","id"),Map.entry("requestId","request_id"),Map.entry("planId","plan_id"),Map.entry("kind","kind"),
        Map.entry("targetId","target_id"),Map.entry("ip","ip"),Map.entry("port","port"),Map.entry("ext","extension"),
        Map.entry("uri","uri"),Map.entry("flowId","flow_id"),Map.entry("flowRevision","flow_rev"),
        Map.entry("result","result"),Map.entry("delivery","delivery"),Map.entry("observation","observation"),
        Map.entry("recording","recording"),Map.entry("codec","codec"));
    private static Row row(ResultSet r,int n)throws SQLException{
        return new Row(r.getString(1),r.getString(2),r.getString(3),r.getString(4),r.getString(5),r.getString(6),
                r.getInt(7),r.getString(8),r.getString(9),r.getString(10),r.getInt(11),r.getString(12),r.getString(13),
                r.getLong(14),r.getLong(15),(Long)r.getObject(16),(Long)r.getObject(17),(Long)r.getObject(18),r.getString(19),
                r.getString(20),r.getString(21),r.getString(22),r.getInt(23),r.getInt(24),r.getString(25),r.getLong(26),r.getInt(27));
    }
    private static long number(String value){
        try{long n=Long.parseLong(value);if(n>=0)return n;}catch(NumberFormatException ignored){}
        throw new Problem("筛选数字、时间或游标无效");
    }
    public long upper(){return db.queryForObject("SELECT COALESCE(MAX(seq),0) FROM vl_probe_call",Long.class);}
    @Transactional(readOnly=true) public Page search(Map<String,String> input){
        var q=new TreeMap<String,String>();
        input.forEach((k,v)->{if(v!=null&&!v.isBlank()){require(v.length()<=256,"筛选条件过长");q.put(k,v.strip());}});
        String cursor=q.remove("cursor"),locate=q.remove("locate");
        require(cursor==null||locate==null,"游标和定位编号不能同时使用");
        long latest=upper(),bound=q.containsKey("upper")?number(q.remove("upper")):latest;
        int limit=q.containsKey("limit")?(int)Math.min(200,number(q.remove("limit"))):10;
        require(limit>0,"每页数量须大于零");
        String scope=Json.digest(List.of(q,bound,limit));
        var where=new StringBuilder(" FROM vl_probe_call WHERE seq<=?");
        var args=new ArrayList<Object>();args.add(bound);
        for(var entry:q.entrySet()){
            String k=entry.getKey(),v=entry.getValue();
            if(FILTERS.containsKey(k)){
                where.append(" AND ").append(FILTERS.get(k)).append("=?");
                args.add(k.equals("port")||k.equals("flowRevision")?number(v):v);
            }else if(k.equals("q")){
                where.append(" AND (LOCATE(?,target_name)>0 OR LOCATE(?,title)>0 OR LOCATE(?,uri)>0 OR id=? OR request_id=? OR plan_id=?)");
                for(int i=0;i<6;i++)args.add(v);
            }else if(k.equals("from")||k.equals("until")){
                where.append(k.equals("from")?" AND started_ms>=?":" AND started_ms<?");args.add(number(v));
            }else if(k.equals("attention"))where.append(" AND ").append(ATTENTION);
            else if(k.equals("connected"))where.append(" AND connected_ms IS NOT NULL");
            else if(k.equals("hasAudio"))where.append("1".equals(v)?" AND recording IN ('READY','PARTIAL')":" AND recording IN ('NONE','FAILED')");
            else throw new Problem("不支持的筛选条件");
        }
        var stats=db.queryForObject("""
            SELECT COUNT(*),COUNT(dial_ms),COUNT(connected_ms),SUM(ended_ms IS NULL),SUM(result='UNKNOWN'),
            SUM(ended_ms IS NOT NULL AND sent>0),SUM(ended_ms IS NOT NULL AND delivery='COMPLETE'),SUM(
            """+ATTENTION+")"+where,(r,n)->new Totals(r.getInt(1),r.getInt(2),r.getInt(3),r.getInt(4),r.getInt(5),
                r.getInt(6),r.getInt(7),r.getInt(8)),args.toArray());
        // 主动刷新时按原通话号找到所在页。普通前后翻页沿用限定范围的双向游标。
        int offset=0;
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
        args.add(limit+1);args.add(locate==null?0:offset);
        var rows=db.query("SELECT "+COLUMNS+where+order+" LIMIT ? OFFSET ?",ProbeRecords::row,args.toArray());
        boolean extra=rows.size()>limit;
        if(extra)rows.removeLast();
        if(reverse)Collections.reverse(rows);
        String next=null,previous=null;
        if(!rows.isEmpty()){
            if(reverse||extra)next=cursor(scope,rows.getLast(),offset+rows.size(),"next");
            if(reverse?extra:offset>0)previous=cursor(scope,rows.getFirst(),Math.max(0,offset-limit),"prev");
        }
        return new Page(rows,stats,bound,next,previous,offset,latest>bound,scope,DEFINITION);
    }
    private static String cursor(String scope,Row edge,int offset,String direction){
        return String.join(".",scope,Long.toString(edge.startedMs()),edge.id(),Integer.toString(offset),direction);
    }
    @Transactional(readOnly=true) public Detail detail(String id){
        var rows=db.query("SELECT "+COLUMNS+",progress,detail FROM vl_probe_call WHERE id=?",(r,n)->{
            var call=row(r,n);
            var binding=db.queryForObject("SELECT binding FROM vl_probe_trigger WHERE id=?",String.class,call.requestId());
            return new Detail(call,Json.read(binding,ProbePolicy.Binding.class),flows.get(call.flowId(),call.flowRevision()),
                    r.getString(28)==null?null:Json.parse(r.getString(28)),r.getString(29)==null?null:Json.parse(r.getString(29)),tracks.list(id));
        },id);
        if(rows.isEmpty())throw new Problem(404,"未找到该通拨测");
        return rows.getFirst();
    }
    public List<Event> events(String id,int after){
        require(after>=0,"事件序号无效");
        return db.query("SELECT seq,data FROM vl_probe_event WHERE call_id=? AND seq>? ORDER BY seq LIMIT 400",
                (r,n)->new Event(r.getInt(1),Json.parse(r.getString(2))),id,after);
    }
    @Transactional(readOnly=true) public Download download(Map<String,String> input){
        var p=search(input);
        var safe=new ArrayList<Map<String,Object>>();
        for(var r:p.rows()){
            Map<String,Object> m=new LinkedHashMap<>();
            m.put("id",r.id());m.put("requestId",r.requestId());m.put("planId",r.planId());m.put("kind",r.kind());
            m.put("targetId",r.targetId());m.put("targetRevision",r.targetRevision());
            m.put("flowId",r.flowId());m.put("flowRevision",r.flowRevision());m.put("codec",r.codec());
            m.put("dueMs",r.dueMs());m.put("dialMs",r.dialMs());m.put("connectedMs",r.connectedMs());m.put("endedMs",r.endedMs());
            m.put("result",r.result());m.put("delivery",r.delivery());m.put("observation",r.observation());
            m.put("recording",r.recording());m.put("sent",r.sent());m.put("total",r.total());
            safe.add(m);
        }
        return new Download(DEFINITION,p.totals(),safe,p.next());
    }
}
