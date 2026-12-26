package cn.voicelab.reports.issues;

import cn.voicelab.common.Problem;
import cn.voicelab.common.Json;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static cn.voicelab.reports.issues.IssueEvidence.*;
import static cn.voicelab.reports.issues.IssueHistory.*;

class IssueHistoryTest {
    private static final Scope SCOPE=new Scope("系统","STREAM","DIRECT","route","9.0","MULTI");
    private Run run(String job,String verdict,int round,String ref){
        String status=switch(verdict){case "ERROR"->"FAILED";case "NONE"->"CANCELLED";default->"DONE";};
        Boolean matched="TIMELY".equals(verdict)?null:Boolean.valueOf("PASS".equals(verdict));
        return new Run(job,job,"任务","COMPLETED",job,"B","版本 "+job,SCOPE,"s","原题",1,round,"same",
            status,verdict,matched,2000,2,null,symptoms(status,verdict,matched,null,false).symptoms(),ref,null);
    }
    @Test void reuseAndGapsNeverRepairAnIssue(){
        var rows=List.of(run("1","WRONG",1,null),run("2","PASS",1,"1"),run("3","NONE",1,null),
                run("4","PASS",1,null),run("5","WRONG",1,null));
        var group=IssueClusters.collect(rows).getFirst();
        assertEquals(1,group.affected());assertEquals(1,group.judged());
        assertEquals(3,group.attempts());assertEquals(2,group.occurrences());
        assertEquals(List.of("新出现","引用旧通话","缺测","新采达标","复发"),
             group.steps().stream().map(IssueClusters.Step::state).toList());
        assertTrue(group.steps().get(3).gap());
        assertEquals(group,IssueClusters.collect(rows).getFirst());
    }
    @Test void noRepairForAnotherRoundOrUnjudgedResult(){
        var rows=List.of(run("1","WRONG",1,null),run("2","PASS",2,null),
                run("3","TIMELY",1,null),run("4","WRONG",1,null));
        var group=IssueClusters.collect(rows).getFirst();
        assertEquals(List.of("新出现","未能验证","间断后检出"),group.steps().stream().map(IssueClusters.Step::state).toList());
        assertEquals(1,group.affected());
    }
    @Test void oneCallCanHaveMultipleSymptomsAndClearIsOnlyAClue(){
        String events="[{\"type\":\"play.clear\",\"ms\":325}]";
        var mark=symptoms("DONE","SILENT",null,events,false);
        assertEquals(List.of("SILENT","WITHDRAWN"),mark.symptoms());assertEquals(325,mark.cue());
        var resumed=symptoms("DONE","SILENT",null,"[{\"type\":\"play.clear\"},{\"type\":\"output.first\"}]",false);
        assertEquals(List.of("SILENT"),resumed.symptoms());
        assertEquals(List.of("ERROR"),symptoms("FAILED","ERROR",false,null,true).symptoms());
    }
    private Event e(String action,String card,int version,String run,String key){
        return new Event(key,action,card,version,"case2",3,run,"1","错误回答","WRONG",2,840,"复核说明");
    }
    @Test void onlyNewOriginalEvidenceForTheExactInputVerifies(){
        var runs=new HashMap<String,Run>();
        List.of(run("0","PASS",1,null),run("1","WRONG",1,null),run("2","PASS",1,"0"),
                run("3","TIMELY",1,null),run("4","PASS",2,null),run("5","PASS",1,null)).forEach(r->runs.put(r.id(),r));
        var history=new IssueHistory(List.of());
        var event=e("OPEN","",0,"1","card");
        history.validate(event,runs);history.apply(new Log(1,"",event));
        for(String id:List.of("0","1","2","3","4"))
            assertThrows(Problem.class,()->history.validate(e("VERIFY","card",1,id,"r"),runs));
        assertEquals(409,assertThrows(Problem.class,()->history.validate(e("VERIFY","card",0,"5","r"),runs)).status);
        var verify=e("VERIFY","card",1,"5","r");
        history.validate(verify,runs);history.apply(new Log(2,"",verify));
        var c=history.cases.get("card").view();
        assertEquals("已验证",c.state());assertEquals("5",c.checks().get("1"));
        assertTrue(Json.write(c).contains("840"));
    }
    @Test void newOriginalFailureAfterVerifiedVersionIsVisibleWithoutChangingHistory(){
        var original=run("1","WRONG",1,null);
        var verified=run("2","PASS",1,null);
        var again=run("3","WRONG",1,null);
        var events=List.of(new Log(1,"",e("OPEN","",0,"1","card")),
                new Log(2,"",e("VERIFY","card",1,"2","confirmation")));
        var view=new IssueHistory(events).cases.get("card").view();
        var groups=IssueClusters.collect(List.of(original,verified,again));
        var index=Map.of("1",original,"2",verified,"3",again);
        assertEquals("3",IssueClusters.relapses(groups,index,List.of(view)).get("card").get("1"));
        assertEquals("已验证",view.state());
        assertEquals(2,view.log().size());
        var gap=IssueClusters.collect(List.of(original,verified,run("2b","NONE",1,null),again));
        assertTrue(IssueClusters.relapses(gap,index,List.of(view)).isEmpty());
        assertEquals("间断后检出",gap.getFirst().steps().getLast().state());
    }
    @Test void splitMergeAndCorrectionAreAppendOnly(){
        var runs=Map.of("1",run("1","WRONG",1,null),"2",run("2","WRONG",2,null));
        var history=new IssueHistory(List.of());
        var logs=new ArrayList<Log>();
        for(var event:List.of(e("OPEN","",0,"1","card"),e("LINK","card",1,"2","link"),
                e("SPLIT","card",2,"2","case2"),e("MERGE","card",3,"1","merge"),e("CORRECT","case2",4,"1","fix"))){
            history.validate(event,runs);
            var log=new Log(logs.size()+1,"",event);
            logs.add(log);history.apply(log);
        }
        var replay=new IssueHistory(logs);
        assertEquals("已合并",replay.cases.get("card").state);
        assertEquals(2,replay.cases.get("case2").links.size());
        assertEquals(3,replay.cases.get("case2").history.size());
        assertEquals(replay.cases.get("case2").view(),history.cases.get("case2").view());
        assertThrows(Problem.class,()->replay.validate(e("UNLINK","card",4,"1","bad"),runs));
    }

    @Test void concurrentVersionsCannotMaskRelapseOrCountAsNewProof(){
        Run first=run("1","WRONG",1,null),pass=run("2","PASS",1,null);
        Run sameFailed=run("3","WRONG",1,null),samePass=run("3","PASS",1,null);
        for(var siblings:List.of(List.of(samePass,sameFailed),List.of(sameFailed,samePass))){
            var rows=new ArrayList<>(List.of(first,pass));
            rows.addAll(siblings);
            var steps=IssueClusters.collect(rows).getFirst().steps();
            assertEquals(1,steps.stream().filter(s->s.state().equals("复发")).count());
            assertEquals(1,steps.stream().filter(s->s.state().equals("新采达标")).count());
            assertEquals(1,steps.stream().filter(s->s.state().equals("同批对照")).count());
        }
    }
    @Test void simultaneousMissingEvidenceDoesNotCreateARepair(){
        var first=run("1","WRONG",1,null);
        var pass=run("2","PASS",1,null);
        var missing=run("2","NONE",1,null);
        var later=run("3","WRONG",1,null);
        for(var rows:List.of(List.of(first,pass,missing,later),List.of(first,missing,pass,later))){
            var steps=IssueClusters.collect(rows).getFirst().steps();
            assertEquals("间断后检出",steps.getLast().state());
            assertTrue(steps.stream().noneMatch(s->s.state().equals("复发")||s.state().equals("新采达标")));
        }
        assertFalse(run("3","NO_OVERLAP",1,null).passes("ERROR"));
        assertFalse(run("3","REVIEW",1,null).passes("ERROR"));
    }
    @Test void compactTransportSharesMetadataNotPrivateInputHashes(){
        List<Run> rows=new ArrayList<>();
        for(int i=1;i<=120;i++)rows.add(run("1","WRONG",i,null));
        Map<String,Object> body=new LinkedHashMap<>();
        IssuePayload.put(body,rows);
        var json=Json.parse(Json.write(body));
        assertEquals(1,json.path("profiles").size());
        assertEquals(1,json.path("topics").size());
        assertEquals(120,json.path("runs").size());
        assertEquals(120,json.path("runs").get(119).path("round").asInt());
        assertTrue(json.path("runs").get(0).path("input").isInt());
        assertTrue(Json.write(body).length()<Json.write(rows).length()*0.65);
    }
}
