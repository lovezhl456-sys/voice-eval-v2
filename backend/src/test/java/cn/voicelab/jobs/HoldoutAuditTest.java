package cn.voicelab.jobs;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class HoldoutAuditTest {
    @Test void expandedAndLegacySpeakerCodesUseStableKeys(){
        assertEquals("s:d12",PlayedOrigins.speakerKey("\u00a0Ｄ１２\u00a0"));
        var key=PlayedOrigins.speakerKey("㍿".repeat(32));
        assertEquals(PlayedOrigins.speakerKey("株式会社".repeat(32)),key);
        assertTrue(key.length()<=128);
        assertNotEquals(PlayedOrigins.speakerKey(key.substring(2)),key);
        var snapshot=HoldoutAudit.summarize(1,"s",true,List.of(fresh("a","new")),
                List.of(new HoldoutAudit.Source("a","f","㍿".repeat(32))),Set.of(key));
        assertEquals(1,snapshot.overlap());
        assertTrue(snapshot.stamp().isBlank());
    }
    private static HoldoutAudit.Member fresh(String id,String name){
        return new HoldoutAudit.Member(id,name,"HOLDOUT",null);
    }
    @Test void onlyDisjointUnusedGroupsCanRequestFirstUseProtection(){
        var groups=List.of(fresh("a","one"),fresh("b","two"));
        var clear=HoldoutAudit.summarize(2,"s",true,groups,List.of(),Set.of());
        assertEquals(2,clear.fresh());
        assertEquals(2,clear.unknownSpeakers());
        assertEquals(64,clear.stamp().length());
        assertNotEquals(clear.stamp(),HoldoutAudit.summarize(2,"t",true,groups,List.of(),Set.of()).stamp());
        assertTrue(HoldoutAudit.summarize(3,"s",true,groups,List.of(),Set.of()).stamp().isBlank());
        assertTrue(HoldoutAudit.summarize(2,"s",false,groups,List.of(),Set.of()).stamp().isBlank());
        assertTrue(HoldoutAudit.summarize(2,"s",true,List.of(fresh("a","one"),fresh("b","one")),List.of(),Set.of()).stamp().isBlank());
        for(var second:List.of(new HoldoutAudit.Source("b","track1",""),new HoldoutAudit.Source("b","track2"," Ｄ１２ "))){
            var data=List.of(new HoldoutAudit.Source("a","track1","d12"),second);
            var result=HoldoutAudit.summarize(2,"s",true,groups,data,Set.of());
            assertEquals(2,result.overlap());
            assertTrue(result.stamp().isBlank());
        }
    }
    @Test void historicalUseSurvivesReassignment(){
        var group=new HoldoutAudit.Member("x","one","REGRESSION","prior");
        var result=HoldoutAudit.summarize(1,"s",true,List.of(group),List.of(),Set.of());
        assertEquals(1,result.seen());assertEquals(0,result.fresh());assertTrue(result.stamp().isBlank());
    }
    @Test void priorSpeakerOrTrackIsNotFreshEvidenceEvenWithNewFamily(){
        var data=List.of(new HoldoutAudit.Source("a","first"," Ｄ１２ "),new HoldoutAudit.Source("a","second",""));
        var rows=List.of(fresh("a","new"));
        for(var key:List.of("t:first","s:d12","t:second")){
            var result=HoldoutAudit.summarize(1,"s",true,rows,data,Set.of(key));
            assertEquals(1,result.overlap());assertEquals(0,result.unknownSpeakers());
            assertTrue(result.stamp().isBlank());
        }
        assertFalse(HoldoutAudit.summarize(1,"s",true,rows,data,Set.of("s:other")).stamp().isBlank());
    }
}
