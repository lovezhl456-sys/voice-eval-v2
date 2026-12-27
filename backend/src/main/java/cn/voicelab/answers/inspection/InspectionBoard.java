package cn.voicelab.answers.inspection;

import cn.voicelab.common.Problem;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.answers.inspection.InspectionEngine.*;

/** 查询只做波形检查和已有证据读取。转写和调用复核工作流有独立的预检、授权和版本。 */
@Service
public class InspectionBoard {
    private final InspectionSource src;
    private final InspectionLog log;
    private final InspectionReviews reviews;
    public InspectionBoard(InspectionSource src,InspectionLog log,InspectionReviews reviews){
        this.src=src;this.log=log;this.reviews=reviews;
    }
    public record Batch(List<String> ids,boolean measure,boolean detail){}
    record State(String run,String job,String sample,String stamp,String type,boolean eligible,String note,
                 SpokenTrack.Scan scan,List<InspectionLog.Item> tasks,List<InspectionReviews.Saved<InspectionReviews.Decision>> opinions,
                 List<InspectionReviews.Saved<InspectionReviews.Rubric>> rubrics){}
    private static SpokenText.Track thin(SpokenText.Track t){return new SpokenText.Track(t.text(),List.of());}
    private static InspectionLog.Item brief(InspectionLog.Item i){
        if(i.local()==null)return i;
        var compact=new Local(i.local().quality(),i.local().turns().stream()
                .map(t->new Turn(t.slice(),thin(t.customer()),thin(t.assistant()),t.cue())).toList());
        return new InspectionLog.Item(i.id(),i.run(),i.step(),i.turn(),i.state(),i.version(),i.source(),
                i.reader(),i.judge(),i.notice(),i.updated(),compact,null,i.receipts());
    }
    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public List<State> read(Batch request){
        InspectionSource.validate(request.ids(),request.detail()?1:request.measure()?16:120);
        var inputs=src.inputs(request.ids());
        var all=new HashMap<String,List<InspectionLog.Item>>();
        for(var task:log.items(inputs))all.computeIfAbsent(task.run(),k->new ArrayList<>()).add(task);
        var results=new ArrayList<State>();
        var opinions=reviews.marks(inputs,request.detail());
        var rubrics=reviews.rubrics(inputs,request.detail());
        var clips=new InspectionSource.ClipReader();
        for(String id:request.ids()){
            var x=inputs.get(id);
            var tasks=all.getOrDefault(id,List.of());
            String note="";
            SpokenTrack.Scan scan=null;
            var cached=tasks.stream().map(InspectionLog.Item::local).filter(Objects::nonNull).findFirst();
            if(!x.eligible())note=!x.status().equals("DONE")?"这通未执行完成":"非应答识别、授权不足或不支持的音轨";
            else if(cached.isPresent()&&!request.measure()&&!request.detail()){
                Local saved=cached.get();
                scan=new SpokenTrack.Scan(saved.quality(),saved.turns().stream().map(Turn::slice).toList());
            }else if(request.measure()||request.detail()){
                try{scan=SpokenTrack.scan(x,src.tracks(x,clips));}
                catch(Problem e){note=e.getMessage();tasks=List.of();}
            }
            boolean ok=x.eligible()&&note.isEmpty();
            results.add(new State(x.id(),x.job(),x.sample(),x.stamp(),x.type(),ok,note,scan,
                    request.detail()?tasks:tasks.stream().map(InspectionBoard::brief).toList(),
                    ok?opinions.getOrDefault(id,List.of()):List.of(),ok?rubrics.getOrDefault(x.sample(),List.of()):List.of()));
        }
        return results;
    }
}
