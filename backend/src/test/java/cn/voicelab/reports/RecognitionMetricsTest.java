package cn.voicelab.reports;

import cn.voicelab.common.Json;
import cn.voicelab.evaluation.Observation;
import cn.voicelab.library.Sample;
import cn.voicelab.reports.BatchSource.Entry;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class RecognitionMetricsTest {
    private Entry row(String id,String text,String status,String verdict){
        String rule=Json.write(Map.of("labelEvent",Map.of("action","ASR","reference","在吗")));
        var spec=new Sample.Spec(List.of("clip"),"","",0,1000,"pcm",rule);
        var metrics=new HashMap<String,Integer>();
        Boolean hit="PASS".equals(verdict)?Boolean.TRUE:"WRONG".equals(verdict)?Boolean.FALSE:null;
        var result=new Observation(verdict,hit,null,null,1000,0,text,"","",List.of(),List.of());
        RecognitionMetrics.record(metrics,"USER",spec,result,"DONE".equals(status));
        return new Entry(id,"s","题","组","SINGLE",id,1,status,verdict,hit,hit,List.of(),null,
                0,1000,false,false,0,null,null,metrics,id,ReviewEvidence.NONE);
    }
    @Test void useTheSameValidRecognitionRowsAndExcludeTimingQuestions(){
        var a=row("x","在吗","DONE","PASS");
        var b=row("x","在吗好的谢谢","DONE","WRONG");
        var c=row("y","在吗","DONE","PASS");
        var d=row("y","","DONE","REVIEW");
        var timing=new Entry("z","s","另一题","组","SINGLE","z",1,"DONE","PASS",true,true,List.of(500),null,
                0,1000,false,false,0,null,null,Map.of(),"z",ReviewEvidence.NONE);
        var first=Map.of(a.key(),a,c.key(),c,timing.key(),timing);
        var second=Map.of(b.key(),b,d.key(),d,timing.key(),timing);
        var common=TrendMetrics.common(List.of(first,second),first.keySet());
        assertEquals(Set.of(a.key()),common.recognition());
        var m=TrendMetrics.summarize(first,first.keySet(),common,false);
        assertEquals(1,m.get("commonAsr"));
        assertEquals(4,m.get("asrChars"));
        assertEquals(2,m.get("commonChars"));
        assertEquals(1,m.get("timingPlanned"));
        assertEquals(1,m.get("timely"));
        var n=TrendMetrics.summarize(second,second.keySet(),common,false);
        assertEquals(2,n.get("asrPlanned"));
        assertEquals(1,n.get("asrScored"));
        assertEquals(4,n.get("commonEdits"));
        assertEquals(2,n.get("commonChars"));
        assertEquals(0,n.get("asrHits"));
        assertNull(b.timing());
        assertFalse(Json.write(n).contains("在吗"));
    }
    @Test void rejectMismatchedVerdictsOrInjectedMetricFields(){
        assertFalse(RecognitionMetrics.scored(row("x","在吗","FAILED","PASS")));
        assertFalse(RecognitionMetrics.scored(row("x","不在","DONE","PASS")));
        assertFalse(RecognitionMetrics.scored(row("x","在吗","DONE","WRONG")));
        var baggage=new HashMap<>(Map.of("transcriptOnly",1,"textEdits",9,"textLength",8));
        RecognitionMetrics.record(baggage,"BENCH",new Sample.Spec(List.of(),"","",0,0,"",""),null,false);
        assertTrue(baggage.isEmpty());
    }
    @Test void aValidRecognitionBatchRequiresTranscriptsButNeverReplyTime(){
        var records=new LinkedHashMap<String,Entry>();
        for(int i=0;i<20;i++){
            var item=row("u"+i,"在吗","DONE","PASS");
            records.put(item.key(),item);
        }
        var versions=List.of("A","B").stream().map(s->new BatchSource.Batch(new BatchSource.Line("job",s),
                "识别",s,"FIXED","DIRECT","v","route",500,0,records)).toList();
        var report=Comparisons.compare(versions,Comparisons.validated(null),"");
        var data=(Map<?,?>)((List<?>)report.get("columns")).get(1);
        assertEquals("通过",data.get("decision"));
        assertEquals(40,data.get("commonChars"));
        assertNull(data.get("p95"));
        var timing=new Comparisons.Gate(1,0,0,100,100,300,null,null,"TIMING","STRICT");
        var result=Comparisons.compare(versions,timing,"");
        var column=(Map<?,?>)((List<?>)result.get("columns")).get(1);
        assertNotEquals("时序通过",column.get("decision"));
        var missing=row("u0","","DONE","REVIEW");
        records.put(missing.key(),missing);
        var partial=Comparisons.compare(versions,Comparisons.validated(null),"");
        var incomplete=(Map<?,?>)((List<?>)partial.get("columns")).get(1);
        assertEquals(38,incomplete.get("commonChars"));
        assertNotEquals("通过",incomplete.get("decision"));
    }
}
