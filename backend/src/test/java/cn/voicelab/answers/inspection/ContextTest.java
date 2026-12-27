package cn.voicelab.answers.inspection;

import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ContextTest {
    private InspectionEngine.Turn item(String q,String a){
        return new InspectionEngine.Turn(null,new SpokenText.Track(q,List.of()),new SpokenText.Track(a,List.of()),null);
    }
    @Test void priorTurnsArePairedAndNeverIncludeFutureOrCurrent(){
        var entries=new ArrayList<InspectionEngine.Turn>();
        for(int i=0;i<8;i++)entries.add(item("q"+i,"a"+i));
        var local=new InspectionEngine.Local(null,entries);
        assertTrue(InspectionEngine.history(local,1).isEmpty());
        assertEquals(List.of("q0","a0","q1","a1"),InspectionEngine.history(local,3));
        assertEquals(List.of("q2","a2","q3","a3","q4","a4","q5","a5"),InspectionEngine.history(local,7));
        entries.set(3,item("字".repeat(1201),"原回答"));
        assertEquals(List.of("q4","a4"),InspectionEngine.history(local,6));
    }
}
