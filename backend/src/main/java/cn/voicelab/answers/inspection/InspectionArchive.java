package cn.voicelab.answers.inspection;

import cn.voicelab.common.Json;
import java.util.*;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

/** 报告快照只保存版本、结论和毫秒证据，不复制任何转写、姓名、音频或备注。 */
@Component
public final class InspectionArchive {
    private final InspectionBoard board;
    public InspectionArchive(InspectionBoard board){this.board=board;}
    public record Turn(int turn,boolean required,Integer endMs,Integer voiceMs,Integer lastMs,Integer labelEndMs,boolean uncertain,boolean tailRisk,
                       int rubric,String rubricHash,int revision,String decision,String playback,Map<String,String> ratings,
                       Integer usefulMs,Integer keyMs,String model,String judge,String machine,
                       int lastReview,boolean guarded,String localTask,String judgeTask){}
    public record Entry(String source,String stamp,String type,String reader,List<Turn> turns,boolean running,
                        long knownNanoUsd,int costUnknown,String missing){}
    static Entry extract(InspectionBoard.State row){
        var local=row.tasks().stream().filter(t->t.local()!=null).findFirst().orElse(null);
        boolean busy=false;long cost=0;int unpriced=0;
        for(var item:row.tasks()){
            if(Set.of("RUNNING","QUEUED").contains(item.state()))busy=true;
            if(!item.step().equals("JUDGE"))continue;
            if(item.receipts().isEmpty()){
                if(item.result()!=null)cost+=item.result().nanoUsd();
                else if(Set.of("FAILED","PAUSED","INTERRUPTED").contains(item.state()))unpriced++;
            }
            for(var bill:item.receipts()){
                if("METERED".equals(bill.state()))cost+=bill.nanoUsd();
                if("UNKNOWN".equals(bill.state()))unpriced++;
            }
        }
        var turns=new ArrayList<Turn>();
        if(row.scan()!=null)for(var t:row.scan().turns()){
            int i=t.turn();
            var rubric=row.rubrics().stream().filter(p->p.turn()==i).findFirst().orElse(null);
            int ver=rubric==null?0:rubric.revision();
            var last=row.opinions().stream().filter(p->p.turn()==i).findFirst().orElse(null);
            var human=last!=null&&last.value().rubricVersion()==ver?last:null;
            var judge=row.tasks().stream().filter(a->local!=null&&a.turn()==i&&a.source().equals(local.id())&&a.result()!=null)
                    .findFirst().orElse(null);
            var h=human==null?null:human.value();
            turns.add(new Turn(i,t.needsAnswer(),t.endMs(),t.voiceMs(),t.lastMs(),t.labelEndMs(),t.uncertain(),t.tailRisk(),ver,
                    rubric==null?"":Json.digest(rubric.value()),human==null?0:human.revision(),
                    h==null?"":h.outcome(),h==null?"":h.playback(),h==null?Map.of():new TreeMap<>(h.ratings()),
                    h==null?null:h.usefulMs(),h==null?null:h.keyMs(),judge==null?"":judge.result().model(),
                    judge==null?"":judge.judge(),judge==null?"":judge.result().evidence().outcome(),
                    last==null?0:last.revision(),judge!=null&&judge.result().evidence().guarded(),
                    local==null?"":local.id(),judge==null?"":judge.id()));
        }
        return new Entry(row.job(),row.stamp(),row.type(),local==null?"":local.reader(),List.copyOf(turns),busy,cost,unpriced,row.note());
    }
    public Map<String,Entry> collect(List<String> runs){
        var list=runs.stream().distinct().toList();
        var evidence=new LinkedHashMap<String,Entry>();
        for(int i=0;i<list.size();i+=16){
            var batch=new InspectionBoard.Batch(list.subList(i,Math.min(list.size(),i+16)),true,false);
            for(var row:board.read(batch)){
                var entry=extract(row);
                require(!entry.running(),"正在处理实播证据，请先等待分析结束或暂停");
                evidence.put(row.run(),entry);
            }
        }
        return evidence;
    }
}
