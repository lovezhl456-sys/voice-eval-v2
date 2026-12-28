package cn.voicelab.jobs;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.library.Sample;
import cn.voicelab.systems.Target;
import java.math.BigDecimal;
import java.util.*;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PlanFactsTest {
    private Sample item(int n,String id,String track,String source){
        var spec=new Sample.Spec(List.of(track),"不可下发","指令"+n,0,500,"pcmu","");
        return new Sample(id,"同名","SINGLE","fp"+n,spec,source,n);
    }
    private Target target(String kind){
        var settings=new Target.Config("","","","","","",200,80,100,0,BigDecimal.ONE);
        return new Target("v","版本","r",kind,settings,true);
    }

    @Test void identityComesFromTheActiveBenchmark(){
        var index=new HashMap<Integer,String>();
        var all=new ArrayList<Sample>();
        for(int n=1;n<=120;n++){
            index.put(n,"id"+n);
            all.add(item(n,"id"+n,"track"+n,"BENCH"));
        }
        var ok=PlanFacts.benchmark(all,index,Set.of("id6"));
        assertTrue(ok.available());assertEquals(120,ok.matched());assertTrue(ok.extra().isEmpty());
        assertEquals(List.of(6),ok.seen());
        Collections.reverse(all);
        assertEquals(120,PlanFacts.benchmark(all,index,Set.of()).matched());
        all.set(0,item(120,"id120","track120","USER"));
        all.set(1,item(119,"different","track119","BENCH"));
        var shortSet=PlanFacts.benchmark(all,index,Set.of());
        assertEquals(118,shortSet.matched());
        assertEquals(List.of(119,120),shortSet.missing());
        assertEquals(List.of(1,2),shortSet.extra());
        index.remove(46);
        assertFalse(PlanFacts.benchmark(all,index,Set.of()).available());
    }

    @Test void independentInputsUseSentInstructionAndCodec(){
        var samples=List.of(item(1,"x","同轨","BENCH"),item(2,"y","同轨","BENCH"));
        var a=PlanFacts.column(target("ECHO"),"A","DIRECT",samples,true);
        var b=PlanFacts.column(target("STREAM"),"B","DIRECT",samples,false);
        var phone=PlanFacts.column(target("STREAM"),"B","PCMA",samples,false);
        assertEquals(1,new HashSet<>(a.inputs()).size());assertNull(a.unit());
        assertEquals(2,new HashSet<>(b.inputs()).size());assertEquals(BigDecimal.ONE,b.unit());
        assertTrue(Collections.disjoint(a.inputs(),b.inputs()));
        assertTrue(Collections.disjoint(b.inputs(),phone.inputs()));
        for(String text:List.of("不可下发","同轨","指令","config","expected","signature"))
            assertFalse(Json.write(b).contains(text));
    }

    @Test void rejectIncomingBeforeLookingUpOrSavingAnything(){
        var planner=new Planner(null,null,null,null,null,null,null,false);
        assertThrows(Problem.class,()->planner.fixed(new Plan.Input("来电","INBOUND",List.of(),List.of("t"),1,null,null,null)));
    }

    @Test void rotatingOrderAndOriginalRepeat(){
        var ids=IntStream.rangeClosed(1,4).mapToObj(Integer::toString).toList();
        var ordered=Schedule.all(ids,List.of("one","two","three"),2,false);
        assertEquals(List.of("A","B","C","B","C","A","C","A","B","A","B","C","B","C","A"),
                ordered.stream().limit(15).map(Plan.Step::slot).toList());
        var second=Schedule.follow(ordered.stream().filter(s->s.round()==2).toList(),"C",List.of("1"),"next");
        assertEquals(List.of(new Plan.Step("1","next","B",2,"",false)),second);
    }
}
