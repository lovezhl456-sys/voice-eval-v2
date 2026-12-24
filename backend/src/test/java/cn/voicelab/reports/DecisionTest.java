package cn.voicelab.reports;

import cn.voicelab.library.Sample;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static cn.voicelab.reports.BatchSource.*;

class DecisionTest {
    private static Sample.Spec sample(List<String> clips,String expected,String prompt,int after){
        return new Sample.Spec(clips,expected,prompt,after,420,"pcm",expected);
    }

    @Test void identityUsesDeliveredConditionsAndIgnoresOnlyScoringMetadata(){
        var base=sample(List.of("x","y"),"a","ask",150);
        var renamed=sample(List.of("x","y"),"b","ask",150);
        var prompted=sample(List.of("x","y"),"a","new",150);
        var delayed=sample(List.of("x","y"),"a","ask",420);
        var reversed=sample(List.of("y","x"),"a","ask",150);
        String first=inputKey(base,"MULTI","DIRECT","CASCADE");
        assertEquals(first,inputKey(renamed,"MULTI","DIRECT","CASCADE"));
        assertNotEquals(first,inputKey(prompted,"MULTI","DIRECT","CASCADE"));
        assertNotEquals(first,inputKey(delayed,"MULTI","DIRECT","CASCADE"));
        assertNotEquals(first,inputKey(reversed,"MULTI","DIRECT","CASCADE"));
        assertNotEquals(first,inputKey(base,"BARGE","DIRECT","CASCADE"));
        assertEquals(inputKey(base,"SINGLE","DIRECT","ECHO"),inputKey(prompted,"SINGLE","DIRECT","ECHO"));
        assertEquals(inputKey(base,"SINGLE","DIRECT","WAV"),inputKey(delayed,"SINGLE","DIRECT","WAV"));
    }

    private static Batch batch(String slot,Boolean... values){
        Map<String,Entry> rows=new LinkedHashMap<>();
        for(int i=0;i<values.length;i++){
            Boolean hit=values[i];
            String verdict=hit==null?"TIMELY":hit?"PASS":"WRONG";
            var e=new Entry("run"+i,"s"+i,"题","USER","SINGLE","fp"+i,1,"DONE",verdict,hit,
                    !Boolean.FALSE.equals(hit),List.of(120),null,0,330,false,false,0,null,null,Map.of(),
                    "input"+i,ReviewEvidence.NONE);
            rows.put(e.key(),e);
        }
        return new Batch(new Line("fixed",slot),"任务",slot,"FIXED","DIRECT","rule","route",1100,0,rows);
    }

    private static Map<?,?> evaluate(Batch b, String scope){
        var a=new Batch(new Line("fixed","A"),"对照","A","FIXED","DIRECT","rule","route",1100,0,b.items());
        var data=Comparisons.compare(List.of(a,b),new Comparisons.Gate(2,80,0,5,0,300,null,null,scope,null),"");
        return (Map<?,?>)((List<?>)data.get("columns")).get(1);
    }

    @Test void contentNeedsEvidenceAndTimingHasItsOwnConclusion(){
        assertEquals("通过",evaluate(batch("B",true,true),"CONTENT").get("decision"));
        assertEquals("不通过",evaluate(batch("B",false,true),"CONTENT").get("decision"));
        var partial=evaluate(batch("B",true,null),"CONTENT");
        assertEquals("待验证",partial.get("decision"));
        assertEquals(1,partial.get("unknown"));
        assertEquals("时序通过",evaluate(batch("B",null,false),"TIMING").get("decision"));
    }

    @Test void manySuccessfulRepeatsCannotMaskAFailingIndependentInput(){
        Batch data=batch("B",true,false);
        var first=data.items().values().iterator().next();
        for(int n=2;n<=10;n++){
            var repeated=new Entry("r"+n,"s0","题","USER","SINGLE",first.fingerprint(),n,"DONE","PASS",
                    true,true,List.of(120),null,0,330,false,false,0,null,null,Map.of(),first.inputKey(),ReviewEvidence.NONE);
            data.items().put(repeated.key(),repeated);
        }
        var report=evaluate(data,"CONTENT");
        assertEquals(2,report.get("inputs"));
        assertEquals(1L,report.get("worstPass"));
        assertEquals("不通过",report.get("decision"));
    }

    @Test void conflictAndLaterRulingAreComputedInRevisionOrder(){
        var first=new ReviewEvidence.Vote(11,"甲","PASS",false,5);
        var second=new ReviewEvidence.Vote(14,"乙","FAIL",false,1);
        var ruling=new ReviewEvidence.Vote(15,"裁决","FAIL",false,null);
        var later=new ReviewEvidence.Vote(16,"乙","PASS",false,5);
        assertEquals("待评",ReviewEvidence.resolve(List.of(first),true).decision());
        assertEquals("分歧",ReviewEvidence.resolve(List.of(first,second),true).decision());
        assertEquals("FAIL",ReviewEvidence.resolve(List.of(second,ruling,first),true).decision());
        assertEquals("PASS",ReviewEvidence.resolve(List.of(first,later,ruling),true).decision());
        assertEquals("FAIL",ReviewEvidence.resolve(List.of(second),false).decision());
    }
}
