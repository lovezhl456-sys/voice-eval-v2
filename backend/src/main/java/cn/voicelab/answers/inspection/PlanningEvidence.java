package cn.voicelab.answers.inspection;

import cn.voicelab.common.Json;
import java.util.*;
import org.springframework.stereotype.Component;

/** 只读取已存的意见和判据版本。禁止在准备计划时重扫音轨、转写或启动复核。 */
@Component
public final class PlanningEvidence {
    public record Cue(String type,boolean invalidAnswer,String revision){}
    private final InspectionBoard board;
    public PlanningEvidence(InspectionBoard board){this.board=board;}

    public Map<String,Cue> existing(Collection<String> ids){
        var result=new HashMap<String,Cue>();
        var list=ids.stream().distinct().toList();
        for(int i=0;i<list.size();i+=100){
            var part=list.subList(i,Math.min(list.size(),i+100));
            for(var state:board.read(new InspectionBoard.Batch(part,false,false))){
                var proof=InspectionArchive.extract(state);
                boolean issue=proof.turns().stream().anyMatch(t->t.required()&&t.revision()>0&&
                        !"DIRECT".equals(t.decision())&&!"CLARIFY".equals(t.decision()));
                var revision=Json.digest(List.of(proof,state.opinions(),state.rubrics()));
                result.put(state.run(),new Cue(state.type(),issue,revision));
            }
        }
        return result;
    }
}
