package cn.voicelab.reports;

import cn.voicelab.reports.BatchSource.*;
import cn.voicelab.reports.TrendCatalog.Point;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 趋势窗口从题次明细重算。自动报告保留原结论，这里显示最新听评和选定的范围。 */
@Service
public class TrendAnalysis {
    public record Request(List<Line> lines,String axis,Line baseline,boolean commonOnly,String suite) {}
    record Skip(Point point,String reason) {}
    record Column(Point point,Map<String,Object> metrics,TrendMetrics.Delta versus,
                  TrendMetrics.Delta previous,int anomalies) {}
    record Segment(String reason,Point reference,String warning,int planned,int commonTexts,int commonTurns,
                   List<Column> points,List<TrendMatrix.Row> rows) {}
    record Group(List<Point> points,String reason) {}
    private final TrendCatalog catalog;
    private final BatchSource source;
    public TrendAnalysis(TrendCatalog catalog,BatchSource source){this.catalog=catalog;this.source=source;}

    @Transactional(readOnly=true)
    public Map<String,Object> analyze(Request q){
        require(q!=null&&q.lines()!=null&&!q.lines().isEmpty()&&q.lines().size()<=100&&
                q.lines().stream().noneMatch(Objects::isNull)&&new HashSet<>(q.lines()).size()==q.lines().size(),"请选择 1 至 100 条不重复的记录");
        require("TIME".equals(q.axis())||"VERSION".equals(q.axis()),"请选择按时间或版本观察");
        var index=new HashMap<Line,Point>();
        // 工作台日常只看本版，只有显式引用旧记录时才读取归档。
        boolean archive=q.lines().stream().map(Line::job).filter(Objects::nonNull)
                .anyMatch(id->id.startsWith("benchmark/")||id.startsWith("tasks/"));
        for(Point p:catalog.choices(archive))index.put(p.line(),p);
        var points=new ArrayList<Point>();
        for(var line:q.lines()){
            Point p=index.get(line);
            require(p!=null,"记录不可用。仅支持已结束的固定任务和旧版归档");
            points.add(p);
        }
        String scope=points.get(0).scope();
        boolean legacy="V8".equals(scope);
        require(points.stream().allMatch(p->p.scope().equals(scope)),"历史归档与 V9 须分开观察");
        require(!legacy||q.axis().equals("TIME"),"历史配置没有可核实的版本顺序，请按运行时间观察");
        if(q.baseline()!=null)require(index.containsKey(q.baseline())&&scope.equals(index.get(q.baseline()).scope())
                &&!index.get(q.baseline()).partial(),"请选择同一来源的完整范围作为基线");
        if(q.axis().equals("TIME"))points.sort(Comparator.comparing(Point::date));
        List<Skip> skipped=new ArrayList<>();
        var groups=split(points,q,skipped);
        var need=new LinkedHashSet<Line>();
        for(var g:groups){
            g.points().forEach(p->need.add(p.line()));
            Point ref=reference(q,g.points(),index);
            if(ref!=null)need.add(ref.line());
        }
        require(need.stream().mapToLong(l->index.get(l).count()).sum()<=60000,"题次过多，请缩小范围后重新计算");
        Map<Line,Batch> data=new HashMap<>();
        for(var batch:source.loadAll(new ArrayList<>(need)))data.put(batch.line(),batch);
        var suites=new TreeSet<String>();
        var segments=new ArrayList<Segment>();
        for(var g:groups){
            var columns=q.axis().equals("VERSION")?latest(g.points(),skipped):g.points();
            var fixed=reference(q,g.points(),index);
            segments.add(segment(columns,fixed,g.reason(),data,suites,q,legacy));
        }
        return Map.of("scope",scope,"selected",points.size(),"segments",segments,"excluded",skipped,
                "suites",suites,"axis",q.axis(),"commonOnly",q.commonOnly(),"suite",Objects.toString(q.suite(),""));
    }

    static List<Group> split(List<Point> points,Request q,List<Skip> skipped){
        var groups=new ArrayList<Group>();
        Point prev=null;
        for(Point p:points){
            if(p.partial()){
                skipped.add(new Skip(p,"局部复测或补跑，附在原批次下"));continue;
            }
            var changes=new ArrayList<String>();
            if(prev!=null){
                if(!q.commonOnly()&&!p.sampleKey().equals(prev.sampleKey()))changes.add("题目或遍次");
                if(!p.mode().equals(prev.mode())||!p.route().equals(prev.route()))changes.add("线路");
                else if("未知".equals(p.route()))changes.add("线路证据缺失，不能确认");
                if(!p.rule().equals(prev.rule()))changes.add("采集规则");
                if(!p.gate().equals(prev.gate()))changes.add("验收门槛或听评口径");
                if(!Objects.equals(p.anchor(),prev.anchor()))changes.add("固定基线");
            }
            if(prev==null||!changes.isEmpty())groups.add(new Group(new ArrayList<>(),prev==null?"":String.join("、",changes)+"变化"));
            groups.get(groups.size()-1).points().add(p);
            prev=p;
        }
        return groups;
    }

    // 排列顺序只来自用户明确选择。重复评测取最新完整记录，同时暴露较新的异常。
    static List<Point> latest(List<Point> points,List<Skip> skipped){
        record Version(String target,String group){}
        var byTarget=new LinkedHashMap<Version,Point>();
        for(Point p:points){
            var identity=new Version(p.target(),p.groupKey());
            Point last=byTarget.get(identity);
            if(last==null||order(p,last)>0)byTarget.put(identity,p);
        }
        for(Point p:points){
            Point chosen=byTarget.get(new Version(p.target(),p.groupKey()));
            if(p!=chosen)skipped.add(new Skip(p,p.date().compareTo(chosen.date())>0?
                    "同版有更晚的异常，保留上次完整结果":"同版本其他运行，可切换到时间轴"));
        }
        return List.copyOf(byTarget.values());
    }
    private static int order(Point a,Point b){
        int complete=Boolean.compare("COMPLETED".equals(a.status()),"COMPLETED".equals(b.status()));
        return complete==0?a.date().compareTo(b.date()):complete;
    }
    private static Point reference(Request q,List<Point> points,Map<Line,Point> index){
        Point first=points.get(0);
        if(q.baseline()!=null)return index.get(q.baseline());
        if(first.anchor()!=null)return index.get(first.anchor());
        return q.axis().equals("VERSION")?latest(points,new ArrayList<>()).get(0):first;
    }
    private static Map<String,Entry> assess(Batch data,boolean timingOnly){
        var map=new LinkedHashMap<String,Entry>();
        data.items().forEach((k,e)->map.put(k,e.assess(timingOnly)));
        return map;
    }
    // 第三个版本缺少的题目不能缩小前两个版本自己的交集。
    private static Set<String> pairKeys(Map<String,Entry> a,Map<String,Entry> b,Request q){
        var keys=new LinkedHashSet<>(a.keySet());
        keys.retainAll(b.keySet());
        if(q.suite()!=null&&!q.suite().isBlank())keys.removeIf(k->!q.suite().equals(a.get(k).suite())||!q.suite().equals(b.get(k).suite()));
        return keys;
    }
    private static Segment segment(List<Point> points,Point ref,String reason,Map<Line,Batch> data,
                                   Set<String> suites,Request q,boolean legacy){
        var first=points.get(0);
        boolean timing=first.gate().timingOnly();
        var columns=points.stream().map(p->assess(data.get(p.line()),timing)).toList();
        var keys=new LinkedHashSet<>(columns.get(0).keySet());
        for(var col:columns)keys.retainAll(col.keySet());
        for(String k:keys)suites.add(columns.get(0).get(k).suite());
        if(q.suite()!=null&&!q.suite().isBlank())
            keys.removeIf(k->columns.stream().anyMatch(c->!q.suite().equals(c.get(k).suite())));
        String warning="";
        var base=ref==null?Map.<String,Entry>of():assess(data.get(ref.line()),timing);
        if(keys.isEmpty())warning="范围内无共同题次，调整题组或版本后再看";
        else if(ref==null||"未知".equals(first.route())||!ref.route().equals(first.route())||!ref.rule().equals(first.rule())||
                !ref.mode().equals(first.mode()))warning="基线线路或采集规则不兼容，未计算相对基线变化";
        else if(!base.keySet().containsAll(keys))warning="基线不能覆盖所选题次，未计算相对基线变化";
        else if(!Objects.equals(first.anchor(),ref.line())&&!ref.gate().equals(first.gate()))
            warning="所选基线的验收口径不同，未计算相对基线变化";
        var common=TrendMetrics.common(columns,keys);
        var summaries=new ArrayList<Column>();
        var rows=new ArrayList<TrendMatrix.Row>();
        for(String k:keys)rows.add(TrendMatrix.row(columns.stream().map(c->c.get(k)).toList(),warning.isEmpty()?base.get(k):null));
        for(int i=0;i<points.size();i++){
            var p=points.get(i);
            var col=columns.get(i);
            var metrics=TrendMetrics.summarize(col,keys,common,legacy);
            var versus=!warning.isEmpty()||ref.line().equals(p.line())?null:
                    TrendMetrics.delta(base,col,pairKeys(base,col,q));
            var previous=i==0?null:TrendMetrics.delta(columns.get(i-1),col,pairKeys(columns.get(i-1),col,q));
            metrics.put("outside",p.count()-keys.size());
            var alerts=new ArrayList<String>();
            if(!legacy&&versus!=null){
                if(versus.regressed()>p.gate().regressions())alerts.add("新增退步超限");
                if(versus.p95Delta()!=null&&versus.p95Delta()>p.gate().latencyDeltaMs())alerts.add("首声 P95 增量超限");
            }
            if(!legacy&&(int)metrics.get("severe")>0)alerts.add("严重错误");
            if(!legacy&&(int)metrics.get("failed")*100d>keys.size()*p.gate().failurePct())alerts.add("执行失败率超限");
            metrics.put("alerts",alerts);
            int issues=0;
            for(var row:rows){
                var cell=row.cells().get(i);
                if(cell.severe()||cell.review()||"FAILED".equals(cell.status())||"退步".equals(cell.change())||
                        Set.of("首次退步","修复后复发","持续失败","未达标").contains(cell.state()))issues++;
            }
            summaries.add(new Column(p,metrics,versus,previous,issues));
        }
        return new Segment(reason,ref,warning,keys.size(),common.texts().size(),common.turns().size(),summaries,rows);
    }
}
