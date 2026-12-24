package cn.voicelab.reports;

import cn.voicelab.common.Problem;
import cn.voicelab.reports.BatchSource.*;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class FollowUpTest {
    private static final Line BASE=new Line("older","C");
    private static final Comparisons.Gate GATE=new Comparisons.Gate(1,80,0,5,0,300,null,null,"TIMING","STRICT");

    private static Entry entry(String id,String group,int round,boolean hold){
        return new Entry("call",id,"题目",group,hold?"HOLD":"SINGLE",id,round,"DONE","PASS",
                null,true,hold?List.of():List.of(100),null,0,500,false,false,0,null,null,
                Map.of(),id,ReviewEvidence.NONE);
    }
    private static Batch batch(Line line,Line source,Entry... entries){
        Map<String,Entry> items=new LinkedHashMap<>();
        for(Entry value:entries)items.put(value.key(),value);
        return new Batch(line,"title","label","FIXED","DIRECT","test","route",200,0,items,source);
    }
    private static Map<?,?> candidate(Map<String,Object> report){
        return (Map<?,?>)((List<?>)report.get("columns")).get(1);
    }

    @Test void onlySelectedRoundsAndGroupsCanContributeToLocalConclusion(){
        var repeat=entry("input","second",2,false);
        var baseline=batch(BASE,null,entry("other","first",1,false),entry("input","second",1,false),repeat);
        var child=batch(new Line("child","B"),BASE,repeat);
        var lines=List.of(baseline,child);
        var local=Comparisons.compare(lines,GATE,"","FOLLOWUP");
        assertEquals(2,local.get("excluded"));
        assertEquals(Set.of("second"),local.get("suites"));
        assertEquals(1,local.get("commonTurns"));
        assertEquals("复测范围时序通过",candidate(local).get("decision"));
        assertThrows(Problem.class,()->Comparisons.compare(lines,GATE,"first","FOLLOWUP"));
        var union=Comparisons.compare(lines,GATE,"");
        assertEquals(2,candidate(union).get("missing"));
        assertEquals("待验证",candidate(union).get("decision"));
        assertNotEquals(union.get("revision"),local.get("revision"));
    }

    @Test void exactLineageAndRoundMembershipAreRequired(){
        var item=entry("same","s",1,false);
        var left=batch(BASE,null,item);
        var wrongSlot=batch(new Line("child","B"),new Line("older","A"),item);
        var wrongRound=batch(new Line("child","B"),BASE,entry("same","s",2,false));
        for(var other:List.of(wrongSlot,wrongRound))
            assertThrows(Problem.class,()->Comparisons.compare(List.of(left,other),GATE,"","FOLLOWUP"));
    }

    @Test void holdOnlyCanPassTimingWithNoFirstSoundButCannotProveContent(){
        var item=entry("silent","s",1,true);
        var pair=List.of(batch(BASE,null,item),batch(new Line("new","A"),null,item));
        var report=Comparisons.compare(pair,GATE,"s");
        assertEquals("题组时序通过",candidate(report).get("decision"));
        assertNull(candidate(report).get("p95"));
        var content=new Comparisons.Gate(1,80,0,5,0,300,null,null,"CONTENT","STRICT");
        assertEquals("待验证",candidate(Comparisons.compare(pair,content,"")).get("decision"));
    }
}
