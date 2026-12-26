package cn.voicelab.reports;

import cn.voicelab.evaluation.Observation;
import cn.voicelab.library.Sample;
import cn.voicelab.common.Json;
import java.util.*;
import static cn.voicelab.reports.BatchSource.*;

/** 只读解释层。原评分、人工验收和自动报告的签名均沿用原始证据。 */
final class DecisionScope {
    private DecisionScope() {}
    static final int REFERENCE_SIZE=120;
    static final int WARNING_SIZE=20;

    // 内部身份只用于去重。对客户端发放本次范围内的行号，不复制文本答案或原始错误消息。
    record Origin(Integer number,boolean audio,int turns) {}
    record Source(String input,boolean reused,boolean recognition,Origin origin) {}
    record Evidence(String id,String input,String status,String verdict,Boolean result,Boolean timing,
                    boolean reused,boolean recognition,List<Integer> waits,Origin origin) {}
    record Row(String sample,String title,int round,List<Evidence> calls,List<String> originals) {}
    record Item(String id,String status,String verdict,Boolean behavior,String change,String reason,
                String original,boolean reused,boolean audio) {}
    record Trial(int round,List<Integer> rows,Boolean passed) {}
    record Group(String state,List<Trial> trials) {}
    record Column(String name,String slot,int inputs,int completed,int failed,int cancelled,int missing,int pending,int reused,
                  int compared,int regressed,int fixed,int unjudged,int originalRegressed,int timingPassed,
                  int timingJudged,int benchmarkDone,boolean small,List<Group> stability,List<Item> items) {}
    record Label(String title,Integer originalNo,int round) {}
    record Scope(int sampleCount,int planned,boolean small,int benchmarkCount,int benchmarkTotal,
                 boolean comparable,boolean timingOnly,List<Label> rows,List<Column> columns,
                 TimingBreakdown.Summary timing) {}

    static Origin origin(Integer number,boolean audio,Sample.Spec spec,String mode,boolean recognition){
        int turns="MULTI".equals(mode)?spec.clips().size():1;
        if(recognition||"HOLD".equals(mode))turns=0;
        if(spec.rule()!=null&&spec.rule().contains("\"labelEvent\"")){
            var event=Json.parse(spec.rule()).path("labelEvent");
            if(!"REPLY".equals(event.path("action").asText())&&!event.path("requireReply").asBoolean())turns=0;
        }
        return new Origin(number,audio,turns);
    }

    static Evidence read(Entry e,Origin origin,boolean referenced) {
        if(e==null)return null;
        return new Evidence(e.id(),e.inputKey(),e.status(),e.verdict(),e.good(),e.timing(),
                referenced||e.reused(),e.metrics().containsKey("transcriptOnly"),e.waits(),origin);
    }

    static Scope compare(List<Batch> batches,List<Comparisons.Cell> cells,boolean linked,boolean compatible,boolean timingOnly) {
        if(batches.stream().anyMatch(b->"V8".equals(b.scope())))return null;
        var rows=new ArrayList<Row>();
        for(var cell:cells){
            List<Evidence> calls=new ArrayList<>();
            for(int i=0;i<batches.size();i++){
                Entry entry=cell.calls().get(i);
                calls.add(read(entry,batches.get(i).origins().get(cell.key()),i==0&&linked));
            }
            rows.add(new Row(cell.calls().stream().filter(Objects::nonNull).findFirst().orElseThrow().fingerprint(),cell.title(),cell.round(),calls,cell.changes()));
        }
        return measure(rows,batches.stream().map(Batch::system).toList(),compatible||batches.getFirst().scope().equals("DEMO"),timingOnly,"B");
    }

    private static Evidence single(Reports.Take take,Source src,String mode){
        if(take==null)return null;
        Observation obs=take.result();
        String verdict=obs==null?"NONE":obs.verdict();
        boolean recording="DONE".equals(take.status())&&obs!=null;
        boolean certain=recording&&!Set.of("REVIEW","NO_OVERLAP","ERROR").contains(verdict);
        Boolean good=certain?obs.good():null;
        if(Boolean.TRUE.equals(good)&&obs.matched()==null&&!"HOLD".equals(mode))good=null;
        Boolean timing=!certain||src.recognition()?null:Set.of("PASS","TIMELY","WRONG").contains(verdict);
        return new Evidence(take.id(),src.input(),take.status(),verdict,good,timing,src.reused(),src.recognition(),
                recording?obs.timings().stream().map(Observation.Timing::waitMs).toList():List.of(),src.origin());
    }

    static Scope report(List<Reports.Row> data,Map<Reports.Take,Source> sources,Map<String,String> names,boolean paired){
        var rows=new ArrayList<Row>();
        var versions=new ArrayList<>(List.of("A"));
        if(paired)versions.add("B");
        for(var r:data){
            var calls=new ArrayList<Evidence>();
            for(int i=0;i<versions.size();i++){
                var take=i==0?r.a():r.b();
                calls.add(single(take,sources.get(take),r.mode()));
                if(take!=null)versions.set(i,names.getOrDefault(take.target(),take.slot()));
            }
            String change=switch(r.change()){
                case "REGRESSED"->"退步";case "FIXED"->"修复";case "BOTH"->"仍失败";case "STABLE"->"保持";default->"待核";
            };
            rows.add(new Row(r.fingerprint(),r.title(),r.round(),calls,List.of("对照",change)));
        }
        String candidate=data.stream().map(Reports.Row::b).filter(Objects::nonNull).map(Reports.Take::slot).findFirst().orElse("B");
        return measure(rows,versions,true,false,candidate);
    }

    private static Integer number(Row row){
        return row.calls().stream().filter(Objects::nonNull).map(Evidence::origin).filter(Objects::nonNull)
                .map(Origin::number).filter(Objects::nonNull).filter(n->n>0&&n<=REFERENCE_SIZE).findFirst().orElse(null);
    }

    static Scope measure(List<Row> rows,List<String> names,boolean compatible,boolean timingOnly,String candidate){
        var labels=rows.stream().map(r->new Label(r.title(),number(r),r.round())).toList();
        int samples=(int)rows.stream().map(Row::sample).distinct().count();
        int benchmark=(int)labels.stream().map(Label::originalNo).filter(Objects::nonNull).distinct().count();
        var columns=new ArrayList<Column>();
        for(int i=0;i<names.size();i++)columns.add(column(rows,labels,i,names.get(i),compatible,
                i==1?candidate:String.valueOf((char)('A'+i))));
        return new Scope(samples,rows.size(),columns.stream().anyMatch(Column::small),benchmark,REFERENCE_SIZE,
                compatible,timingOnly,labels,columns,TimingBreakdown.analyze(rows,names.size()));
    }

    static String exclusion(String status,String verdict){
        if("FAILED".equals(status)||"ERROR".equals(verdict))return "执行失败";
        if("CANCELLED".equals(status))return "已取消";
        if("MISSING".equals(status))return "缺测";
        if(!"DONE".equals(status))return "尚未结束";
        return switch(verdict){
            case "REVIEW"->"需要复核";
            case "NO_OVERLAP"->"未形成重叠";
            case "NONE"->"未保存结果";
            default->"";
        };
    }
    static String reason(Evidence e){
        if(e==null)return "缺测";
        String why=exclusion(e.status(),e.verdict());
        if("REVIEW".equals(e.verdict())&&e.recognition()&&"DONE".equals(e.status()))return "缺少可判的识别终稿";
        if(!why.isEmpty())return why;
        return e.result()!=null?"":e.recognition()?"缺少识别终稿":"无可判回答";
    }

    static String change(Boolean a,Boolean b){
        if(a==null||b==null)return "不可判";
        if(a.equals(b))return a?"保持":"仍失败";
        return a?"退步":"修复";
    }

    private static Item item(Row row,int index,boolean compatible){
        Evidence e=row.calls().get(index),a=row.calls().getFirst();
        String why=reason(e);
        Boolean score=why.isEmpty()?e.result():null;
        if(index>0&&why.isEmpty()){
            if(!compatible)why="采集条件不同";
            else if(!reason(a).isEmpty())why="对照"+reason(a);
        }
        String delta=index==0?"对照":why.isEmpty()?change(a.result(),score):"不可判";
        return new Item(e==null?"":e.id(),e==null?"MISSING":e.status(),e==null?"NONE":e.verdict(),
                score,delta,why,index==0?"对照":row.originals().get(index),e!=null&&e.reused(),
                e!=null&&e.origin()!=null&&e.origin().audio());
    }

    private static Column column(List<Row> rows,List<Label> labels,int index,String name,boolean compatible,String slot){
        var items=new ArrayList<Item>();
        var grouped=new LinkedHashMap<String,SortedMap<Integer,List<Integer>>>();
        var inputs=new HashMap<String,String>();
        var done=new HashMap<Integer,Boolean>();
        for(var row:rows){
            var e=row.calls().get(index);
            if(e!=null)inputs.put(row.sample(),e.input());
        }
        int completed=0,failed=0,cancelled=0,missing=0,pending=0,reused=0;
        int unknown=0,regressed=0,fixed=0,old=0,timed=0,timely=0;
        for(int i=0;i<rows.size();i++){
            Row row=rows.get(i);
            var e=row.calls().get(index);
            Item it=item(row,index,compatible);
            items.add(it);
            switch(it.status()){
                case "DONE"->completed++;
                case "FAILED"->failed++;
                case "CANCELLED"->cancelled++;
                case "MISSING"->missing++;
                default->pending++;
            }
            if(it.reused())reused++;
            if(e!=null&&e.timing()!=null&&"DONE".equals(e.status())){
                timed++;if(e.timing())timely++;
            }
            if(labels.get(i).originalNo()!=null)done.merge(labels.get(i).originalNo(),"DONE".equals(it.status()),Boolean::logicalAnd);
            if("退步".equals(it.original()))old++;
            if(!it.reason().isEmpty())unknown++;
            if("退步".equals(it.change()))regressed++;
            if("修复".equals(it.change()))fixed++;
            // 某版全缺时仅保留缺口，不能借用另一版的投递条件增加独立输入。
            String input=inputs.get(row.sample());
            if(input!=null)grouped.computeIfAbsent(input,k->new TreeMap<>())
                    .computeIfAbsent(row.round(),k->new ArrayList<>()).add(i);
        }
        List<Group> groups=grouped.values().stream().map(byRound->stability(byRound,items)).toList();
        return new Column(name,slot,groups.size(),completed,failed,cancelled,missing,pending,reused,
                rows.size()-unknown,regressed,fixed,unknown,old,timely,timed,
                (int)done.values().stream().filter(Boolean::booleanValue).count(),groups.size()<WARNING_SIZE,groups,items);
    }

    private static Group stability(SortedMap<Integer,List<Integer>> rounds,List<Item> items){
        var trials=new ArrayList<Trial>();
        boolean missing=false;
        int passed=0;
        for(var block:rounds.entrySet()){
            var scores=block.getValue().stream().map(i->items.get(i).behavior()).toList();
            boolean incomplete=scores.stream().anyMatch(Objects::isNull);
            missing|=incomplete;
            Boolean score=scores.contains(false)?Boolean.FALSE:incomplete?null:Boolean.TRUE;
            if(Boolean.TRUE.equals(score))passed++;
            trials.add(new Trial(block.getKey(),block.getValue(),score));
        }
        String state=missing?"证据不全":trials.size()==1?(passed==1?"本遍通过":"本遍未过"):
                passed==0?"全部未过":passed==trials.size()?"每遍通过":"有过有失";
        return new Group(state,trials);
    }
}
