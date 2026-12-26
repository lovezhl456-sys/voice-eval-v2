package cn.voicelab.reports;

import cn.voicelab.reports.BatchSource.*;
import cn.voicelab.common.Json;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

@Service
public class Comparisons {
    public record Gate(int minInputs,double passPct,int regressions,double failurePct,double unknownPct,
                       int latencyDeltaMs,Double maxCost,Integer minHearing,String assessment,String hearingPolicy) {
        public Gate {
            assessment=Objects.toString(assessment,"CONTENT");
            hearingPolicy=Objects.toString(hearingPolicy,"STRICT");
        }
        boolean timingOnly(){return "TIMING".equals(assessment);}
        boolean strict(){return "STRICT".equals(hearingPolicy);}
    }
    public record Request(List<Line> lines,Gate gate,String suite,String range) {}
    public record Cell(String key,String title,String suite,String mode,int round,List<Entry> calls,List<String> changes) {}
    private final BatchSource source;
    public Comparisons(BatchSource source){this.source=source;}

    public static Gate validated(Gate value){
        var gate=value==null?new Gate(20,80,0,5,0,300,null,null,null,null):value;
        require(Set.of("CONTENT","TIMING").contains(gate.assessment()) &&
                Set.of("STRICT","COVERAGE").contains(gate.hearingPolicy()),"请选择验收范围和听评规则");
        require(gate.minInputs()>0 && gate.regressions()>=0 && gate.latencyDeltaMs()>=0 &&
                (gate.maxCost()==null||gate.maxCost()>=0) && (gate.minHearing()==null||gate.minHearing()>=0) &&
                List.of(gate.passPct(),gate.failurePct(),gate.unknownPct()).stream().allMatch(x->x>=0&&x<=100),"验收门槛超出范围");
        return gate;
    }

    @Transactional
    public Map<String,Object> analyze(Request q){
        require(q!=null && q.lines()!=null && q.lines().size()>=2 && q.lines().size()<=5 &&
                new HashSet<>(q.lines()).size()==q.lines().size(),"请选 2 至 5 个不同的批次和版本组合");
        var batches=source.loadAll(q.lines());
        var gate=validated(q.gate());
        String range=Objects.toString(q.range(),"ALL");
        require(Set.of("ALL","FOLLOWUP").contains(range),"不支持的对比范围");
        return compare(batches,gate,Objects.toString(q.suite(),""),range);
    }

    static Map<String,Object> compare(List<Batch> batches,Gate gate,String suite){
        return compare(batches,gate,suite,"ALL");
    }

    static Map<String,Object> compare(List<Batch> batches,Gate gate,String suite,String range){
        Batch firstBatch=batches.get(0),second=batches.get(1);
        boolean linked=batches.size()==2 && firstBatch.line().equals(second.basis());
        boolean follow="FOLLOWUP".equals(range);
        require(!follow||linked,"复测必须选择原任务中指定的对照版本与复测版本");
        if(follow)require(firstBatch.items().keySet().containsAll(second.items().keySet()),
                "原始输入和轮次不一致，请改用完整范围核对");
        var keys=new LinkedHashSet<String>();
        var suites=new TreeSet<String>();
        for(var b:batches)b.items().forEach((k,e)->{
            if(follow && !second.items().containsKey(k))return;
            suites.add(e.suite());
            if(suite.isBlank()||suite.equals(e.suite()))keys.add(k);
        });
        require(!keys.isEmpty(),"当前题组没有可比较的输入，请重新选择");
        var rows=new ArrayList<Cell>();
        var waits=new ArrayList<List<Integer>>();
        for(var b:batches)waits.add(new ArrayList<>());
        int complete=0;
        for(String key:keys){
            List<Entry> items=batches.stream().map(b->b.items().get(key))
                    .map(e->e==null?null:e.assess(gate.timingOnly())).toList();
            Entry first=items.stream().filter(Objects::nonNull).findFirst().orElseThrow();
            var changes=items.stream().map(x->change(items.get(0),x,gate.timingOnly())).toList();
            rows.add(new Cell(key,first.title(),first.suite(),first.mode(),first.round(),items,changes));
            if(items.stream().anyMatch(e->e==null || !"DONE".equals(e.status())))continue;
            complete++;
            int n=items.stream().mapToInt(e->e.waits().size()).min().orElse(0);
            for(int t=0;t<n;t++){
                int i=t;
                if(items.stream().anyMatch(e->e.waits().get(i)==null||e.waits().get(i)<0))continue;
                for(int j=0;j<items.size();j++)waits.get(j).add(items.get(j).waits().get(t));
            }
        }
        boolean demo=batches.stream().anyMatch(b->b.scope().equals("DEMO"));
        require(!demo||batches.stream().allMatch(b->b.scope().equals("DEMO")),"示例和真实任务不能混在一起比较");
        boolean compatible=batches.stream().allMatch(b->b.scope().equals("FIXED") &&
                b.mode().equals(batches.get(0).mode()) && b.rule().equals(batches.get(0).rule()) &&
                b.route().equals(batches.get(0).route()) && !"未知".equals(b.route()));
        int excluded=linked?firstBatch.items().size()-second.items().size():0;
        boolean local=follow&&excluded>0;
        var commonAsr=new HashSet<String>();
        for(var row:rows)if(row.calls().stream().allMatch(RecognitionMetrics::scored))commonAsr.add(row.key());
        var columns=new ArrayList<Map<String,Object>>();
        for(int i=0;i<batches.size();i++){
            var summary=column(i,batches.get(i),rows,waits.get(i),waits.get(0),gate,compatible,demo,commonAsr);
            if(i>0&&compatible&&(local||!suite.isBlank())){
                var decision=summary.get("decision").toString();
                if(decision.equals("通过")||decision.equals("时序通过"))
                    summary.put("decision",(local?"复测范围":"题组")+decision);
            }
            columns.add(summary);
        }
        var result=new LinkedHashMap<String,Object>();
        result.put("columns",columns);result.put("rows",rows);result.put("complete",complete);
        result.put("commonTurns",waits.get(0).size());result.put("gate",gate);
        result.put("demo",demo);result.put("compatible",compatible);result.put("suites",suites);result.put("suite",suite);
        // 绑定已生效参数、所有对比行和最新听评修订。备注改动即使不改变分数也会使旧确认失效。
        result.put("range",range);result.put("linked",linked);
        result.put("baselineCount",firstBatch.items().size());result.put("followUpCount",linked?second.items().size():null);
        result.put("excluded",Math.max(0,excluded));result.put("local",local);
        result.put("revision",Json.digest(result));
        // 仅由现有行和只读来源派生的解释层不改变原版冻结或回归重算签名。
        var analysis=DecisionScope.compare(batches,rows,linked,compatible,gate.timingOnly());
        if(analysis!=null)result.put("scopeAnalysis",analysis);
        return result;
    }

    static String change(Entry a,Entry b,boolean timingOnly){
        if(a==null||b==null)return "缺测";
        if(a.good()==null||b.good()==null)return "待核";
        if(!timingOnly && (a.hit()==null)!=(b.hit()==null) && a.good() && b.good())return "口径不同";
        if(a.good()&&!b.good())return "退步";
        if(!a.good()&&b.good())return "修复";
        return a.good()?"保持":"仍失败";
    }

    private static Map<String,Object> column(int idx,Batch batch,List<Cell> rows,List<Integer> waits,
                  List<Integer> baseline,Gate gate,boolean compatible,boolean demo,Set<String> commonAsr){
        var entries=rows.stream().map(row->row.calls().get(idx)).filter(Objects::nonNull).toList();
        int n=rows.size(),missing=n-entries.size(),judged=0,hit=0,good=0,failed=0,unknown=missing;
        int severe=0,reviewed=0,reused=0,early=0,lag=0,answered=0,charged=0;
        double cost=0;
        int timely=0,needsAnswer=0,conflicts=0,rejections=0,undecided=0,rulings=0,flagged=0;
        Map<String,Integer> worst=new HashMap<>();
        for(var e:entries){
            if(e.hit()!=null){judged++;if(e.hit())hit++;}
            if(Boolean.TRUE.equals(e.good()))good++;
            if(Boolean.TRUE.equals(e.timing()))timely++;
            // 原话识别只有最终转写。它没有助手首声，也不应阻止同题文字对照通过。
            if(!"HOLD".equals(e.mode())&&!e.metrics().containsKey("transcriptOnly"))needsAnswer++;
            if(e.review().flagged())flagged++;
            if(e.review().disputed())conflicts++;
            if(e.review().rejected())rejections++;
            if(e.review().pending())undecided++;
            if(e.review().adjudicatedFail())rulings++;
            // 同源的多道题或多遍运行，按最差结果计一次。已失败低于未知，未知低于通过。
            worst.merge(e.inputKey(),e.good()==null?0:e.good()?1:-1,Math::min);
            if(e.good()==null)unknown++;
            if(e.status().equals("FAILED"))failed++;
            if(e.status().equals("DONE"))answered++;
            if(e.severe())severe++;
            if(e.reviews()>0)reviewed++;
            if(e.reused())reused++;
            if(e.verdict().equals("EARLY"))early++;
            lag=Math.max(lag,e.lag());
            if(e.cost()!=null && !e.reused()){cost+=e.cost();charged++;}
        }
        long passed=worst.values().stream().filter(v->v==1).count();
        long uncertain=worst.values().stream().filter(v->v==0).count();
        long lost=rows.stream().filter(r->r.changes().get(idx).equals("退步")).count();
        long fixed=rows.stream().filter(r->r.changes().get(idx).equals("修复")).count();
        long ambiguous=rows.stream().filter(r->Set.of("缺测","待核","口径不同").contains(r.changes().get(idx))).count();
        Integer p95=Reports.p95(waits),base=Reports.p95(baseline);
        var blocks=new ArrayList<String>();
        var pending=new ArrayList<String>();
        boolean recognitionOnly=!entries.isEmpty()&&entries.stream().allMatch(e->e.metrics().containsKey("transcriptOnly"));
        if(gate.timingOnly()&&recognitionOnly)
            pending.add("原话识别题没有时序成绩，请按内容核对或单独选择时序题");
        if(!compatible)pending.add(demo?"示例不能用于发布":"采集规则或线路不一致，旧报告仅用于观察");
        if(worst.size()<gate.minInputs())pending.add("独立输入不足");
        if(!gate.timingOnly()&&judged==0)pending.add(recognitionOnly?"缺少可核对的识别终稿":needsAnswer>0?
                "无可判回答，请核对预期与回答文字或选择仅测时序":"静默任务只验证时序，请切换验收范围");
        if(gate.strict()){
            if(flagged>0)pending.add("快速复听有待核意见");
            if(undecided>0)pending.add(conflicts>0?"人工听评存在未决分歧":"人工听评尚无定论");
            if(rejections>0)blocks.add(rulings>0?"人工裁决不通过":"人工听评不通过");
        }
        if(missing>0 || entries.stream().anyMatch(e->e.status().equals("CANCELLED")))pending.add("存在缺测或取消");
        if(waits.isEmpty()&&needsAnswer>0)pending.add("无共同有效话轮");
        if(100d*Math.max(ambiguous,unknown)>gate.unknownPct()*n)pending.add("待核比例超限");
        if(gate.minHearing()!=null&&reviewed<gate.minHearing())pending.add("听评覆盖不足");
        if(gate.maxCost()!=null){
            if(charged<entries.size()-reused)pending.add("费用证据不足");
            if(cost>gate.maxCost())blocks.add("费用超限");
        }
        if(severe>0)blocks.add("存在严重错误");
        if(lost>gate.regressions())blocks.add("新增退步超限");
        if(100d*failed>gate.failurePct()*n)blocks.add("执行失败超限");
        if(100d*(passed+uncertain)<gate.passPct()*worst.size())blocks.add("独立输入达标率不足");
        else if(100d*passed<gate.passPct()*worst.size())pending.add("现有证据不足以达到通过率");
        if(p95!=null&&base!=null&&p95-base>gate.latencyDeltaMs())blocks.add("共同首声 P95 增量超限");
        var m=new LinkedHashMap<String,Object>();
        m.put("line",batch.line());m.put("title",batch.title());m.put("system",batch.system());
        m.put("mode",batch.mode());m.put("rule",batch.rule());m.put("scope",batch.scope());m.put("route",batch.route());
        m.put("original",batch.items().size());m.put("planned",entries.size());m.put("inputs",worst.size());
        m.put("worstPass",passed);m.put("worstUnknown",uncertain);m.put("timely",timely);
        RecognitionMetrics.summarize(m,entries,commonAsr);
        m.put("quickPending",flagged);m.put("unresolved",undecided);m.put("conflicts",conflicts);
        m.put("reviewFailed",rejections);m.put("adjudicatedFail",rulings);
        m.put("completed",answered);m.put("failed",failed);m.put("unknown",unknown);m.put("missing",missing);
        m.put("good",good);m.put("hit",hit);m.put("judged",judged);m.put("early",early);
        m.put("regressed",lost);m.put("fixed",fixed);m.put("reviewed",reviewed);
        m.put("rating",entries.stream().filter(e->e.listening()!=null).mapToDouble(Entry::listening).average().stream().boxed().findFirst().orElse(null));
        m.put("severe",severe);m.put("p95",p95);m.put("lag",lag);m.put("elapsedMs",batch.elapsed());
        m.put("reused",reused);m.put("reserved",batch.reserve()*(entries.size()-reused));m.put("charged",charged);
        m.put("cost",charged>0?cost:null);m.put("blocks",blocks);m.put("pending",pending);
        var metrics=new TreeMap<String,Integer>();
        for(String key:List.of("asr","answer","tts","heap","wav")){
            var stats=entries.stream().filter(e->!e.reused()&&e.metrics().containsKey(key))
                .mapToInt(e->e.metrics().get(key)).summaryStatistics();
            if(stats.getCount()>0)metrics.put(key,key.equals("heap")?stats.getMax():(int)Math.round(stats.getAverage()));
        }
        m.put("metrics",metrics);
        m.put("decision",idx==0?"对照":!compatible?"仅观察":!blocks.isEmpty()?"不通过":!pending.isEmpty()?"待验证":gate.timingOnly()?"时序通过":"通过");
        return m;
    }
}
