package cn.voicelab.reports;

import cn.voicelab.evaluation.Observation;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ReportsTest {
    private Reports.Take item(String verdict,Boolean match){
        var o=new Observation(verdict,match,500,null,1000,0,"","","",List.of(),List.of());
        return new Reports.Take("test","A","target","DONE",o,null,null,null,null);
    }

    @Test void probabilitiesUseCommonTurnsAndKeepMissingValues(){
        assertNull(Reports.p95(List.of()));
        assertEquals(2900,Reports.p95(List.of(3000,1000)));
        assertEquals("UNKNOWN",Reports.change(item("TIMELY",null),item("PASS",true)));
        assertEquals("REGRESSED",Reports.change(item("PASS",true),item("ERROR",null)));
        assertEquals("FIXED",Reports.change(item("LATE",true),item("PASS",true)));
        assertEquals("UNKNOWN",Reports.change(item("NO_OVERLAP",null),item("TIMELY",null)));
    }
}
