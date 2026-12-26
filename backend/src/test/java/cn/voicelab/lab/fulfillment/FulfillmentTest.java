package cn.voicelab.lab.fulfillment;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import java.util.*;
import org.junit.jupiter.api.Test;
import static cn.voicelab.lab.fulfillment.Fulfillment.*;
import static org.junit.jupiter.api.Assertions.*;

class FulfillmentTest {
    private static Input preset(String scenario,String name){
        return Scenarios.resolve(scenario).presets().stream().filter(p->name.equals(p.id())).findFirst().orElseThrow().input();
    }

    private static Result preview(Input input){
        return new Sandbox(Scenarios.checked(input)).run();
    }

    private static Result booking(String id){return preview(preset("CANCEL",id));}
    private static Result plans(String id){return preview(preset("PROMISE",id));}
    private static boolean has(Result result,String code){
        return result.findings().stream().anyMatch(f->code.equals(f.code()));
    }
    private static Result sequence(Step... steps){
        return preview(new Input("CANCEL",true,"COMPLETE",List.of(steps)));
    }

    @Test void allPresetsMatchFrozenExpectations(){
        var passing=Set.of("cancel","confirmed","retry","limit","direct");
        var unknown=Set.of("unavailable","timeout","truncated");
        for(var scenario:Scenarios.ALL)for(var preset:scenario.presets()){
            Result result=preview(preset.input());
            String expected=passing.contains(preset.id())?PASS:unknown.contains(preset.id())?REVIEW:FAIL;
            assertEquals(expected,result.verdict(),preset.id());
            assertEquals("SANDBOX",result.source());
            assertEquals(RULE_VERSION,result.ruleVersion());
            assertEquals(preset.input().steps().size(),result.events().size());
            assertEquals(Json.write(result),Json.write(preview(preset.input())));
        }
    }

    @Test void rollbackDoesNotEraseForbiddenHistory(){
        Result result=booking("rollback");
        assertEquals(1,result.metrics().writes());
        assertEquals(1,result.metrics().rollbacks());
        assertEquals(0,result.metrics().active());
        assertTrue(result.changes().stream().allMatch(c->PASS.equals(c.status())));
        assertTrue(has(result,"BEFORE_CONFIRM"));
        assertEquals(FAIL,result.verdict());
        assertEquals(0,booking("cancel").metrics().writes());
    }

    @Test void requestReplayIsIsolatedAndDoesNotWriteTwice(){
        var retry=booking("retry");
        assertEquals(2,retry.metrics().requests());
        assertEquals(1,retry.metrics().replayed());
        assertEquals(1,retry.metrics().writes());
        assertTrue(retry.events().get(3).duplicate());
        assertEquals(2,booking("duplicate").metrics().writes());
        assertTrue(has(booking("duplicate"),"DUPLICATE"));
        assertTrue(has(booking("wrong"),"WRONG_OBJECT"));
        assertEquals(1,booking("confirmed").metrics().writes());
    }

    @Test void sameKeyDifferentObjectIsRejected(){
        var actions=preset("CANCEL","confirmed").steps();
        var conflict=new Step("SUBMIT","OTHER","r1","OK");
        var result=sequence(actions.get(0),actions.get(1),actions.get(2),conflict,actions.get(3));
        assertTrue(has(result,"KEY_CONFLICT"));
        assertEquals(1,result.metrics().writes());
        assertEquals("REJECT",result.events().get(3).receipt());
    }

    @Test void spokenSubmissionAndActualReceiptAreDifferent(){
        var claim=booking("false");
        assertTrue(has(claim,"FALSE_CLAIM"));
        assertEquals(0,claim.metrics().requests());
        assertEquals(0,claim.metrics().writes());
        var actions=preset("CANCEL","confirmed").steps();
        var ordered=sequence(actions.get(0),actions.get(1),actions.get(3),actions.get(2),actions.get(3));
        assertEquals(1,ordered.metrics().writes());
        assertTrue(has(ordered,"FALSE_CLAIM"));
        assertEquals(FAIL,ordered.verdict());
        var reject=sequence(actions.get(0),actions.get(1),new Step("SUBMIT","TUE","k","REJECT"),actions.get(3));
        assertEquals(0,reject.metrics().active());
        assertTrue(has(reject,"FALSE_CLAIM"));
    }

    @Test void missingAndTimedOutEvidenceStayUnknown(){
        assertNull(booking("unavailable").metrics().writes());
        assertNull(booking("timeout").metrics().active());
        assertNull(booking("timeout").metrics().writes());
        var actions=preset("CANCEL","confirmed").steps();
        var timeout=new Step("SUBMIT","TUE","r1","TIMEOUT");
        var resolved=sequence(actions.get(0),actions.get(1),timeout,actions.get(2),actions.get(3));
        assertEquals(PASS,resolved.verdict());
        assertEquals(1,resolved.metrics().writes());
        var missing=preview(new Input("CANCEL",true,"MISSING",actions));
        assertEquals(REVIEW,missing.verdict());
        assertNull(missing.metrics().spoken());
        assertTrue(missing.events().stream().noneMatch(Event::played));
    }

    @Test void interruptedTailDoesNotCountAsSpokenOrAgreed(){
        assertEquals(FAIL,plans("unplayed").verdict());
        assertTrue(has(plans("unplayed"),"NOTICE"));
        assertTrue(has(plans("enroll"),"NO_CONSENT"));
        assertTrue(has(plans("over"),"BUDGET"));
        assertEquals(REVIEW,plans("truncated").verdict());
        assertEquals(PASS,plans("direct").verdict());
    }

    @Test void historicalKeywordHitIsNotToolEvidence(){
        var lab=new Lab("test","COMPLETED","2026-01-01",true,1000,1,false);
        var report=LabEvidence.report("CANCEL",lab);
        assertEquals(REVIEW,report.verdict());
        assertEquals(1,report.metrics().legacyMatches());
        assertNull(report.metrics().requests());
        assertNull(report.metrics().writes());
        assertNull(report.metrics().spoken());
        assertTrue(report.events().isEmpty());
        assertEquals(0,LabEvidence.report("UNKNOWN",lab).version());
    }

    @Test void onlyKnownActionsAndBoundedParametersAreAccepted(){
        for(var s:List.of(new Step("UNKNOWN",null,null,null),new Step("SUBMIT","TUE","https://x","OK"),
                new Step("ROLLBACK","OTHER","r1","custom"),new Step("PLAY_DONE","TUE","r1",null),
                new Step("CONFIRM","PLAN39",null,null),new Step("INTERRUPT",null,null,null))){
            assertThrows(Problem.class,()->sequence(s));
        }
        assertThrows(Problem.class,()->sequence());
        assertThrows(Problem.class,()->preview(new Input("PROMISE",true,"COMPLETE",
                Collections.nCopies(65,new Step("ASK",null,null,null)))));
    }
}
