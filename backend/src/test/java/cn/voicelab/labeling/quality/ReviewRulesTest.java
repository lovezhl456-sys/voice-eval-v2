package cn.voicelab.labeling.quality;

import cn.voicelab.common.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static cn.voicelab.labeling.quality.ReviewRules.*;
import static org.junit.jupiter.api.Assertions.*;

class ReviewRulesTest {
    @Test void shortVoiceRescueCannotEnterLowRiskSampling(){
        var part=Json.MAPPER.createObjectNode().put("status","pending").put("startMs",0).put("endMs",1600);
        assertTrue(lowRisk(part));
        assertFalse(lowRisk(part.put("recovered",true)));
    }
    @Test void independentZeroErrorBound(){
        assertEquals(1,upper(0));assertEquals(.09503,upper(30),.00001);
        assertTrue(upper(298)>.01);assertTrue(upper(299)<.01);
        assertEquals(299,minimum(1));assertEquals(59,minimum(5));
    }
    @Test void unknownAndConflictingDecisionsAreNotAgreement(){
        var missing=new Answer("UNSURE","",null,null,"");
        assertFalse(agree(missing,missing));
        assertTrue(agree(new Answer("TEXT","Ａ b。",null,null,""),new Answer("TEXT","aB",null,null,"")));
        assertFalse(agree(new Answer("TEXT","可以",null,null,""),new Answer("TEXT","不可以",null,null,"")));
        assertTrue(sameName("Ａ 甲","a甲"));
    }
    @Test void blindTimeIsRelativeToBoundedClip(){
        var task=new Window("item",3,0,"group",1200,1850,2000,1400,1850,"");
        var correct=check("BOUNDARY",task,new Answer("RANGE","",200,650,""),false);
        assertEquals(1400,correct.startMs());assertEquals(1850,correct.endMs());
        assertTrue(matches("BOUNDARY",task,correct));
        assertTrue(near(500,620));assertFalse(near(500,621));
        assertThrows(Problem.class,()->check("BOUNDARY",task,new Answer("RANGE","",200,801,""),false));
        assertThrows(Problem.class,()->check("TURN",task,new Answer("RANGE","",0,1,""),true));
        assertThrows(Problem.class,()->check("TEXT",task,new Answer("TEXT","。",null,null,""),false));
    }
    @Test void sampleWholeTrackAndExcludeUnionOfKnownRanges(){
        var doc=Json.MAPPER.createObjectNode().put("id","x").put("version",1).put("durationMs",10500);
        var items=doc.putArray("items");
        assertEquals(10500,gaps(doc,"g").stream().mapToInt(w->w.to()-w.from()).sum());
        items.addObject().put("startMs",1500).put("endMs",6000);
        items.addObject().put("startMs",800).put("endMs",3200);
        items.addObject().put("startMs",7100).put("endMs",7200).put("status","excluded");
        var windows=gaps(doc,"g");
        assertEquals(2,windows.size());assertEquals(800,windows.getFirst().end());
        assertEquals(6000,windows.getLast().start());assertEquals(10500,windows.getLast().end());
        assertEquals(1,ReviewCatalog.sample(windows,10).size());
    }
    @Test void searchTagsDoNotIncludeReferenceBusinessDetails(){
        assertEquals("NUMBER",tag("100 元？"));
        assertEquals("QUESTION",tag("还要吗？"));
        assertEquals("OTHER",tag("谢谢"));
        var x=Json.MAPPER.createObjectNode().put("startMs",100).put("endMs",1300);
        assertTrue(lowRisk(x));x.put("overlapMs",100);assertFalse(lowRisk(x));
        x.remove("overlapMs");x.putArray("risks").add("停顿后有续声，核对是否接话");
        assertFalse(lowRisk(x));
    }
}
