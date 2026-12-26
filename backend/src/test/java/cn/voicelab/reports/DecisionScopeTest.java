package cn.voicelab.reports;

import cn.voicelab.common.Json;
import cn.voicelab.evaluation.Observation;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static cn.voicelab.reports.BatchSource.*;
import static cn.voicelab.reports.DecisionScope.*;

class DecisionScopeTest {
    private static Entry entry(String id,String input,int round,String verdict,Integer... waits){
        boolean pass=verdict.equals("PASS");
        String status=switch(verdict){case "ERROR"->"FAILED";case "CANCELLED"->"CANCELLED";default->"DONE";};
        return new Entry(id+round,id,id,"USER","SINGLE",id,round,status,verdict,
                "DONE".equals(status)?pass:null,pass,Arrays.asList(waits),null,0,0,false,false,0,null,null,
                Map.of(),input,ReviewEvidence.NONE);
    }
    private static Batch batch(String slot,List<Entry> list){
        var all=new LinkedHashMap<String,Entry>();
        for(var e:list)all.put(e.key(),e);
        return new Batch(new Line("job",slot),"任务",slot,"FIXED","DIRECT","v","线路",100,0,all);
    }
    private static final Comparisons.Gate GATE=new Comparisons.Gate(8,80,0,5,0,300,null,null,"CONTENT","STRICT");
    private static Map<String,Object> report(Batch... lines){
        return Comparisons.compare(List.of(lines),GATE,"");
    }
    private static Scope scope(Map<String,Object> result){return (Scope)result.get("scopeAnalysis");}
    @Test void failedTransportKeepsOldRuleButDoesNotProveBehaviorLoss(){
        var a=batch("A",List.of(entry("a","one",1,"PASS",300)));
        var b=batch("B",List.of(entry("a","one",1,"ERROR")));
        var result=report(a,b);
        var problem=scope(result).columns().get(1);
        assertEquals(1,problem.failed());
        assertEquals(1,problem.originalRegressed());
        assertEquals(0,problem.compared());
        assertEquals(0,problem.regressed());
        assertEquals(1,problem.unjudged());
        assertEquals("执行失败",problem.items().getFirst().reason());
        assertNull(problem.items().getFirst().behavior());
        var raw=(Map<?,?>)((List<?>)result.get("columns")).get(1);
        assertEquals("不通过",raw.get("decision"));
        assertEquals(1L,raw.get("regressed"));
        var legacy=new LinkedHashMap<>(result);
        legacy.remove("scopeAnalysis");
        Object revision=legacy.remove("revision");
        assertEquals(revision,Json.digest(legacy));
        assertTrue(Json.parse(Json.write(result)).path("scopeAnalysis").has("timing"));
        var wrong=scope(report(a,batch("B",List.of(entry("a","one",1,"WRONG",310))))).columns().get(1);
        assertEquals(1,wrong.regressed());
        assertEquals(1,wrong.compared());
        assertEquals(0,wrong.failed());
    }
    @Test void eightSamplesRepeatedDoNotBecomeTwentyFourInputs(){
        for(boolean duplicate:List.of(false,true)){
            var entries=new ArrayList<Entry>();
            for(int i=0;i<8;i++)for(int r=1;r<=3;r++)
                entries.add(entry("q"+i,"input"+(duplicate&&i==7?0:i),r,"PASS",100));
            var result=report(batch("A",entries),batch("B",entries));
            var data=scope(result);
            assertEquals(8,data.sampleCount());assertEquals(24,data.planned());
            assertEquals(duplicate?7:8,data.columns().get(1).inputs());
            assertTrue(data.small());assertEquals(0,data.benchmarkCount());
            var col=(Map<?,?>)((List<?>)result.get("columns")).get(1);
            assertEquals(duplicate?"待验证":"通过",col.get("decision"));
        }
    }
    @Test void distinguishAllRepeatOutcomesAndKeepOriginalRound(){
        List<Entry> a=new ArrayList<>(),b=new ArrayList<>();
        for(int n=0;n<4;n++)for(int i=1;i<=3;i++){
            String id="q"+n;
            a.add(entry(id,id,i,"PASS",200));
            if(n==2&&i==3)continue;
            b.add(entry(id,id,i,n==3||n==1&&i==2?"WRONG":"PASS",200));
        }
        a.add(entry("only","only",7,"PASS",400));b.add(entry("only","only",7,"PASS",400));
        var data=scope(report(batch("A",a),batch("B",b))).columns().get(1);
        assertEquals(List.of("每遍通过","有过有失","证据不全","全部未过","本遍通过"),
                data.stability().stream().map(Group::state).toList());
        assertEquals(1,data.missing());
        assertEquals(7,data.stability().getLast().trials().getFirst().round());
    }
    @Test void allVersusPairCountsAndInterpolationStayIndependent(){
        var data=scope(report(batch("A",List.of(entry("x","one",1,"PASS",100,500,-80,900))),
                batch("B",List.of(entry("x","one",1,"PASS",800,400,120,300))),
                batch("C",List.of(entry("x","one",1,"PASS",400,600,350)))));
        var time=data.timing();
        assertEquals(2,time.all().count());assertEquals(2,time.all().excluded());
        assertEquals(3,time.pairs().getFirst().count());
        assertEquals(480,time.all().series().getFirst().p95());
        assertEquals(95,time.all().fraction());
        var b=time.all().series().get(1);
        assertEquals(300,b.deltaP95());assertEquals(660,b.pairedDeltaP95());
        assertEquals(-80,time.points().get(2).values().getFirst());
        assertEquals("抢答",time.points().get(2).reasons().getFirst());
        assertEquals("缺话轮",time.points().getLast().reasons().getLast());
    }
    @Test void pairedJobUsesTheSameExecutionContractAndKeepsReference(){
        var good=new Observation("PASS",true,200,null,0,0,"","","",List.of(),null);
        var bad=new Observation("ERROR",null,null,null,0,0,"","","",List.of(),null);
        var a=new Reports.Take("a","A","t","DONE",good,"","","",null);
        var b=new Reports.Take("b","B","t2","FAILED",bad,"","","",null);
        var sources=new IdentityHashMap<Reports.Take,Source>();
        sources.put(a,new Source("key",true,false,new Origin(4,true,1)));
        sources.put(b,new Source("key",false,false,new Origin(4,false,1)));
        var job=DecisionScope.report(List.of(new Reports.Row("s","题","SINGLE","f",4,1,a,b,Reports.change(a,b))),
                sources,Map.of("t","旧","t2","新"),true);
        assertEquals(1,job.benchmarkCount());
        assertEquals(1,job.columns().getFirst().reused());
        assertEquals(0,job.columns().get(1).benchmarkDone());
        assertEquals("不可判",job.columns().get(1).items().getFirst().change());
        assertEquals(0,job.timing().all().count());
        assertNull(job.timing().all().series().get(1).p95());
    }
}
