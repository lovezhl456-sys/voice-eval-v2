package cn.voicelab.reports;

import cn.voicelab.reports.BatchSource.Entry;
import java.util.*;

/** 同一张图固定话轮和文字的交集。两两差值则重新按该对版本取交集。 */
final class TrendMetrics {
    private TrendMetrics(){}
    record Turn(String key,int number){}
    record Common(Set<String> texts,Set<Turn> turns,Set<String> recognition) {}
    record Delta(int compared,int regressed,int fixed,int texts,int hitDelta,int turns,
                 Integer p95Delta,Integer p50Delta) {}
    static boolean done(Entry e){return e!=null&&"DONE".equals(e.status());}
    static Boolean score(Entry e){
        if(!done(e))return null;
        return "V8".equals(e.verdict())?e.hit():e.good();
    }
    static Common common(List<Map<String,Entry>> lines,Collection<String> keys){
        Set<String> texts=new LinkedHashSet<>();
        Set<Turn> turns=new LinkedHashSet<>();
        Set<String> recognition=new HashSet<>();
        if(!lines.isEmpty())for(String k:keys){
            var entries=lines.stream().map(l->l.get(k)).toList();
            if(!entries.stream().allMatch(TrendMetrics::done))continue;
            if(entries.stream().allMatch(e->e.hit()!=null))texts.add(k);
            if(entries.stream().allMatch(RecognitionMetrics::scored))recognition.add(k);
            int limit=entries.stream().mapToInt(e->e.waits().size()).min().orElse(0);
            for(int n=0;n<limit;n++){
                int i=n;
                if(entries.stream().allMatch(e->e.waits().get(i)!=null&&e.waits().get(i)>=0))turns.add(new Turn(k,i));
            }
        }
        return new Common(texts,turns,recognition);
    }
    static List<Integer> waits(Map<String,Entry> entries,Common common){
        return common.turns().stream().map(t->entries.get(t.key()).waits().get(t.number())).toList();
    }
    static int hits(Map<String,Entry> entries,Common common){
        return (int)common.texts().stream().filter(k->Boolean.TRUE.equals(entries.get(k).hit())).count();
    }
    static Integer median(List<Integer> values){
        if(values.isEmpty())return null;
        var ordered=values.stream().sorted().toList();
        int n=values.size();
        return (int)Math.round((ordered.get((n-1)/2)+ordered.get(n/2))/2d);
    }

    static Delta delta(Map<String,Entry> a,Map<String,Entry> b,Collection<String> keys){
        var scope=common(List.of(a,b),keys);
        var left=waits(a,scope);
        var right=waits(b,scope);
        int assessed=0,lost=0,fixed=0;
        for(String k:keys){
            Boolean prev=score(a.get(k)),now=score(b.get(k));
            if(prev==null||now==null)continue;
            assessed++;
            if(prev&&!now)lost++;
            if(!prev&&now)fixed++;
        }
        return new Delta(assessed,lost,fixed,scope.texts().size(),hits(b,scope)-hits(a,scope),left.size(),
            left.isEmpty()?null:Reports.p95(right)-Reports.p95(left),left.isEmpty()?null:median(right)-median(left));
    }

    static Map<String,Object> summarize(Map<String,Entry> items,Collection<String> keys,Common common,boolean legacy){
        int done=0,errors=0,missing=0,judged=0,hit=0,unknown=0,early=0,silent=0,holds=0,barge=0,stops=0;
        int billable=0,unjudged=0,back=0,mistakes=0,noOverlap=0,rejected=0,severe=0,checked=0,charged=0,reused=0,timely=0,manual=0;
        double cost=0;
        Map<String,Boolean> worst=new HashMap<>();
        for(String key:keys){
            Entry e=items.get(key);
            if(e==null){missing++;continue;}
            if(e.reused())reused++;
            else if(done(e)||"FAILED".equals(e.status())){
                billable++;
                if(e.cost()!=null){cost+=e.cost();charged++;}
            }
            if(e.reviews()>0)checked++;
            if(e.needsReview())manual++;
            if(e.review().rejected())rejected++;
            if(e.severe())severe++;
            if(!legacy)worst.merge(e.inputKey(),Boolean.TRUE.equals(score(e)),(x,y)->x&&y);
            if(!done(e)){
                if("FAILED".equals(e.status()))errors++;else missing++;
                continue;
            }
            done++;
            if(score(e)==null)unknown++;
            if(e.hit()!=null){judged++;if(e.hit())hit++;}else if(!"HOLD".equals(e.mode()))unjudged++;
            if(Boolean.TRUE.equals(e.timing()))timely++;
            if(e.waits().stream().anyMatch(v->v!=null&&v<0)||"EARLY".equals(e.verdict()))early++;
            if(!"HOLD".equals(e.mode())&&("SILENT".equals(e.verdict())||e.waits().stream().anyMatch(Objects::isNull)))silent++;
            if("HOLD".equals(e.mode()))holds++;
            if(Set.of("BARGE","BACKCHANNEL").contains(e.mode())){
                if(e.stop()==null||"NO_OVERLAP".equals(e.verdict())){if(!legacy)noOverlap++;continue;}
                if(e.stop()<0||"REVIEW".equals(e.verdict()))continue;
                if("BARGE".equals(e.mode())){
                    barge++;if(e.stop()<=800)stops++;
                }else if(Set.of("PASS","TIMELY","WRONG","MISSTOP").contains(e.verdict())){
                    back++;if("MISSTOP".equals(e.verdict()))mistakes++;
                }
            }
        }
        var w=waits(items,common);
        Map<String,Object> result=new LinkedHashMap<>();
        result.put("planned",keys.size());result.put("completed",done);result.put("failed",errors);result.put("missing",missing);
        result.put("unjudged",unjudged);result.put("judged",judged);result.put("hit",hit);result.put("unknown",unknown);
        result.put("commonTexts",common.texts().size());result.put("commonHit",hits(items,common));
        result.put("commonTurns",w.size());result.put("p50",median(w));result.put("p95",Reports.p95(w));
        result.put("early",early);result.put("silent",silent);result.put("holds",holds);
        if(!legacy){
            RecognitionMetrics.summarize(result,keys.stream().map(items::get).toList(),common.recognition());
            result.put("timely",timely);result.put("barge",barge);result.put("stops",stops);
            result.put("feedback",back);result.put("mistakes",mistakes);result.put("noOverlap",noOverlap);
            result.put("sampleCount",keys.stream().map(items::get).filter(Objects::nonNull).map(Entry::fingerprint).distinct().count());
            result.put("small",worst.size()<DecisionScope.WARNING_SIZE);
            result.put("behaviorUnknown",errors+missing+unknown);
            result.put("behaviorScored",done-unknown);
            result.put("cancelled",keys.stream().map(items::get).filter(Objects::nonNull).filter(e->"CANCELLED".equals(e.status())).count());
            result.put("inputs",worst.size());result.put("passed",worst.values().stream().filter(Boolean::booleanValue).count());
            result.put("reviewed",checked);result.put("manual",manual);result.put("rejected",rejected);result.put("severe",severe);
            result.put("billable",billable);result.put("reused",reused);result.put("charged",charged);result.put("cost",charged>0?cost:null);
        }
        return result;
    }
}
