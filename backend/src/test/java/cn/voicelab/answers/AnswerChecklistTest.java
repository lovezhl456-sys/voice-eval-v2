package cn.voicelab.answers;

import cn.voicelab.common.Problem;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class AnswerChecklistTest {
    @Test void legacyOrEmptyFeedbackCarriesNoChecklist(){
        assertNull(new AnswerReviews.Checklist(null,""," ",null).checked("COMPLETE",1500));
    }
    @Test void checklistUsesOnlyTheSavedRecordingAndRejectsContradictions(){
        var partial=new AnswerReviews.Checklist("YES","NO","  第二个要求  ",1499);
        assertEquals("第二个要求",partial.checked("PARTIAL",1500).point());
        assertThrows(Problem.class,()->partial.checked("COMPLETE",1500));
        assertThrows(Problem.class,()->partial.checked("PARTIAL",1499));
        assertThrows(Problem.class,()->new AnswerReviews.Checklist("NO","NA","",0).checked("COMPLETE",1500));
        assertThrows(Problem.class,()->new AnswerReviews.Checklist("","UNKNOWN","",0).checked("UNKNOWN",1500));
        assertThrows(Problem.class,()->new AnswerReviews.Checklist("","","", -1).checked("GENERAL",1500));
        assertThrows(Problem.class,()->new AnswerReviews.Checklist("","","答".repeat(201),0).checked("GENERAL",1500));
        assertEquals(0,new AnswerReviews.Checklist("YES","NA",null,0).checked("COMPLETE",1500).cueMs());
    }
}
