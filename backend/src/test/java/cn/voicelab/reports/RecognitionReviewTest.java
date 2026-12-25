package cn.voicelab.reports;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class RecognitionReviewTest {
    private RecognitionReview.Check check(String state,String verdict,String heard){
        return RecognitionReview.explain("r","订单五","a",3,1,null,state,verdict,heard);
    }
    @Test void keepRecordedBasisButNeverInferManualReview(){
        assertEquals("unspecified",check("DONE","PASS","订单五").source());
        for(String basis:new String[]{"manual","assisted","reference","other"}){
            var c=RecognitionReview.explain("r","订单五","a",3,1,basis,"DONE","PASS","订单五");
            assertEquals(basis.equals("other")?"unspecified":basis,c.source());
        }
    }
    @Test void explainRecognizedTextWithTheOriginalVerdict(){
        var number=check("DONE","WRONG","订单５");
        assertTrue(number.notation());
        assertEquals(1,number.score().edits());
        assertEquals(3,number.score().length());
        assertEquals(0,check("DONE","PASS","订单五。").score().edits());
        assertFalse(check("DONE","WRONG","订货5").notation());
    }
    @Test void missingResultsAndChangedVerdictsDoNotEnterTheDenominator(){
        assertNull(check("FAILED","ERROR","订单五").score());
        assertNull(check("DONE","REVIEW","订单五").score());
        assertNull(check("DONE","WRONG","").score());
        assertTrue(check("DONE","PASS","订单5").notice().contains("原判"));
    }
}
