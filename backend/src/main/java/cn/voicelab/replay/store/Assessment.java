package cn.voicelab.replay.store;

import cn.voicelab.replay.compare.TrialDiff;
import cn.voicelab.replay.engine.Trial;
import java.util.*;
import static cn.voicelab.replay.engine.Trial.*;

/** 使用冻结的断言判定，不从本次结果创建新基线。 */
record Assessment(String outcome,TrialDiff difference,List<Check> checks) {
    private static Long measure(Suites.Expect e,Detail d){
        var summary=d.summary();
        var b=summary.total();
        Long padding=summary.padding();
        if(!e.action().equals("FINAL")){
            boolean before=e.action().equals("BEFORE_TAKE");
            String name=before?"TAKE":e.action();
            var step=d.steps().stream().filter(s->s.frame()==e.frame()&&s.action().equals(name)).findFirst().orElse(null);
            if(step==null)return null;
            if(before&&step.seq()==1)return 0L;
            var row=before?d.steps().get(step.seq()-2):step;
            b=row.balance();padding=row.padding();
        }
        if(b==null)return null;
        return switch(e.field()){
            case "pending" -> b.pending();
            case "written" -> b.written();
            case "cleared" -> b.cleared();
            case "enqueued" -> b.enqueued();
            case "inFlight" -> b.inFlight();
            case "padding" -> padding;
            case "peak" -> (long)summary.peak();
            case "endMs" -> summary.endMs()==null?null:summary.endMs().longValue();
            case "firstMs" -> summary.firstMs()==null?null:summary.firstMs().longValue();
            case "lagMs" -> d.transport()==null||d.observation()==null?null:(long)d.observation().lagMs();
            default -> null;
        };
    }
    static Assessment grade(Trial trial,Suites.Item item,TrialDiff diff,String earlier){
        var d=trial.detail();var issues=new ArrayList<>(d.checks());
        String failure=item==null?"":item.choice().failure();
        boolean expected=!failure.isEmpty()&&failure.equals(d.failure());
        if(!failure.equals(d.failure()))issues.add(new Check("STATUS",0,0,"failure",failure,d.failure()));
        boolean missing=false;
        if(item!=null)for(var e:item.choice().expect()){
            Long n=measure(e,d);
            if(n==null)missing=true;
            if(n==null||n<e.min()||n>e.max())issues.add(new Check("ASSERT",0,e.frame(),e.action()+"/"+e.field(),
                    e.min()+"–"+e.max(),n==null?"未知":n.toString()));
        }
        boolean failed=!issues.isEmpty()||diff!=null&&diff.verdict().equals("FAILED");
        boolean previous=Set.of("NEW_FAILURE","PERSISTENT","FAILED").contains(earlier);
        String outcome;
        if(!expected&&!d.failure().isEmpty())outcome=previous?"PERSISTENT":"NEW_FAILURE";
        else if(diff!=null&&!diff.comparable())outcome="INCOMPARABLE";
        else if(missing)outcome="MISSING";
        else if(failed)outcome=previous?"PERSISTENT":"NEW_FAILURE";
        else if(expected)outcome="EXPECTED";
        else if(!TrialDiff.full(d)||!d.summary().gaps().isEmpty()||item!=null&&item.reference()==null&&item.choice().expect().isEmpty())
            outcome="MISSING";
        else if(previous)outcome="RECOVERED";
        else outcome=Set.of("PASSED","RECOVERED","UNCHANGED").contains(earlier)?"UNCHANGED":"PASSED";
        return new Assessment(outcome,diff,List.copyOf(issues));
    }
}
