package cn.voicelab.regression;

import cn.voicelab.common.Problem;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class CalendarRuleTest {
    private long ms(String iso){return Instant.parse(iso).toEpochMilli();}

    @Test void previewUsesLocalWeekdayAndInclusiveDeadline(){
        var rule=new CalendarRule("WEEKLY","Asia/Shanghai","08:00",1,ms("2026-12-28T00:00:00Z")).checked();
        assertEquals(List.of(ms("2026-12-21T00:00:00Z"),ms("2026-12-28T00:00:00Z")),rule.preview(ms("2026-12-20T18:03:00Z")));
        assertNull(rule.next(ms("2026-12-28T00:00:00Z")));
        assertNull(CalendarRule.ONCE.next(0));
    }
    @Test void dstOverlapDoesNotIssueTwoRoundsForOneDate(){
        var rule=new CalendarRule("DAILY","America/New_York","01:30",1,null).checked();
        long first=rule.next(ms("2026-11-01T04:00:00Z"));
        assertEquals(ms("2026-11-01T05:30:00Z"),first);
        assertEquals(ms("2026-11-02T06:30:00Z"),rule.next(first));
    }
    @Test void dstGapAndBadInputsAreExplicit(){
        var spring=new CalendarRule("DAILY","America/New_York","02:30",1,null).checked();
        assertEquals(ms("2026-03-08T07:30:00Z"),spring.next(ms("2026-03-08T05:00:00Z")));
        assertThrows(Problem.class,()->new CalendarRule("DAILY","bad","02:30",1,null).checked());
        assertThrows(Problem.class,()->new CalendarRule("DAILY","UTC","25:30",1,null).checked());
    }
}
