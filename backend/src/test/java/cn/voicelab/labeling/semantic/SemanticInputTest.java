package cn.voicelab.labeling.semantic;

import cn.voicelab.common.Json;
import cn.voicelab.labeling.BatchCases;
import cn.voicelab.labeling.LabelCases;
import cn.voicelab.labeling.queue.ScopeEvidence;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class SemanticInputTest {
    private BatchCases.Choice choice(String linked){
        var request=new LabelCases.Request(3,1,300,1900,"题目","不能发","旧提示","timing","replyConfirmed",1800,false,null);
        var preview=new LabelCases.Preview("题目","WAIT",200,850,1600,"旧参考","旧指令","clip","draft","replyConfirmed",1500,false,null);
        return new BatchCases.Choice("id",3,"名字",1,"assisted","参考",linked,request,preview,"");
    }
    @Test void exactClipEvidenceAndSafeProjection(){
        var current=Json.parse("""
          {"track":"first","durationMs":3000,"proposal":"p","other":"对侧",
           "items":[{"startMs":100,"endMs":300,"text":"题外","status":"pending","alternative":"候选"},
             {"startMs":300,"endMs":500,"text":"怎么选","status":"timing","notes":"笔记","suggestion":"p","suggestionIndex":0},
             {"startMs":600,"endMs":700,"text":"排除","status":"excluded"},
             {"startMs":800,"endMs":950,"text":"旧识别跨界","status":"pending","suggestion":"p","suggestionIndex":1},
             {"startMs":960,"endMs":1050,"text":"来自另一段","textFromMs":250,"status":"pending"},
             {"startMs":1150,"endMs":1800,"text":"只看乙","status":"pending","machine":true,"alternative":"分歧"},
             {"startMs":1800,"endMs":2100,"text":"横跨","status":"pending"},
             {"startMs":2100,"endMs":2200,"text":"题外2","status":"pending"}]}
          """);
        var previous=Json.parse("""
          {"track":"first","items":[{"startMs":303,"endMs":500,"alternative":"旧分歧"},
            {"startMs":280,"endMs":940,"text":"旧识别跨界"}]}
          """);
        var x=SemanticInput.project(choice(""),current,previous,2);
        assertTrue(x.reply());
        assertEquals(List.of("怎么选","只看乙"),x.passages().stream().map(SemanticInput.Passage::text).toList());
        assertFalse(x.passages().getFirst().checked());
        assertFalse(x.passages().getLast().checked());
        assertEquals(3,x.coverage().inside());assertEquals(2,x.coverage().outside());assertEquals(1,x.coverage().partial());
        assertTrue(x.coverage().needsReview());
        assertTrue(x.coverage().hints().stream().anyMatch(h->h.previous()&&h.version()==2&&h.startMs()==303));
        assertEquals(x.pin(),SemanticInput.project(choice("sample"),current,previous,2).pin());
        assertEquals("OUTSIDE",ScopeEvidence.region(1900,2000,300,1900));
        assertEquals("INSIDE",ScopeEvidence.region(300,1900,300,1900));
        assertEquals("PARTIAL",ScopeEvidence.region(290,1910,300,1900));
    }
    @Test void outsideOnlyAndPriorTextRevision(){
        var d=Json.parse("""
            {"track":"a","proposal":"p","durationMs":2000,"items":[
             {"startMs":0,"endMs":200,"status":"pending","leadMs":30},
             {"startMs":300,"endMs":500,"text":"确认过","status":"approved","suggestion":"p","suggestionIndex":0}]}
            """);
        var previous=Json.parse("""
             {"track":"a","items":[{"startMs":300,"endMs":500,"alternative":"候选"}]}
             """);
        var x=SemanticInput.project(choice("case"),d,previous,2);
        assertTrue(x.passages().getFirst().checked());
        assertFalse(x.coverage().needsReview());
        assertEquals(1,x.coverage().outside());
        assertEquals(1,x.coverage().hints().size());
        assertFalse(ScopeEvidence.textConfirmed(Json.parse("""
             {"text":"只核动作","reviews":{"timing":true,"text":false},"status":"approved"}
             """)));
    }
}
