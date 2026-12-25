package cn.voicelab.labeling;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class CaseProposalTest {
    private ObjectNode doc(){
        return (ObjectNode)Json.parse("""
        {"title":"试题","durationMs":6300,"version":3,"proposal":"p","items":[
          {"startMs":250,"endMs":1800,"machine":true},
          {"startMs":2150,"endMs":3020,"machine":true},
          {"startMs":3320,"endMs":4200,"status":"timing","action":"REPLY"}
        ]}
        """);
    }
    @Test void keepShortBreathsButRespectAnEarlierConfirmedEnd(){
        var doc=doc();
        var p=CaseProposal.suggest(doc,2,"timing");
        assertEquals(0,p.fromMs());assertEquals(4600,p.toMs());
        var first=(ObjectNode)doc.path("items").path(0);
        first.put("endMs",1340);
        assertEquals(1970,CaseProposal.suggest(doc,2,"timing").fromMs());
        first.put("endMs",1800).put("machine",false).put("status","timing").put("action","REPLY");
        assertEquals(1970,CaseProposal.suggest(doc,2,"timing").fromMs());
        assertThrows(Problem.class,()->CaseProposal.suggest(doc,1,"timing"));
        assertThrows(Problem.class,()->CaseProposal.suggest(doc,2,"text"));
    }
    @Test void timingAndTranscriptUseSeparateWindows(){
        var d=doc();
        var segment=(ObjectNode)d.path("items").path(2);
        segment.put("status","approved").put("text","录音").put("action","CONTINUE");
        var turn=CaseProposal.suggest(d,2,"timing");
        var text=CaseProposal.suggest(d,2,"text");
        assertEquals(0,turn.fromMs());assertEquals(4600,turn.toMs());
        assertEquals(3320,text.fromMs());assertEquals(4200,text.toMs());
        assertTrue(turn.instruction().isBlank());assertTrue(text.instruction().isBlank());
    }
}
