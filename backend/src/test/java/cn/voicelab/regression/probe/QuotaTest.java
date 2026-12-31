package cn.voicelab.regression.probe;
import cn.voicelab.jobs.probe.ProbePolicy.Limits;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class QuotaTest {
    @Test void cumulativeAndBudgetTakePrecedenceOverCalendarDay(){
        var limits=new Limits(1,2,5000,100000L);
        assertEquals(Quota.TOTAL_LIMIT,Quota.of(limits,1000,2,2000,1));
        assertEquals(Quota.BUDGET_LIMIT,Quota.of(limits,3000,1,3000,1));
        assertEquals(Quota.DAILY_FULL,Quota.of(limits,1000,1,1000,1));
        assertEquals(Quota.AVAILABLE,Quota.of(limits,1000,1,1000,0));
    }
    @Test void exactBudgetAndZeroReserveAreUsable(){
        var limits=new Limits(4,4,1000,90000L);
        assertEquals(Quota.AVAILABLE,Quota.of(limits,1000,0,0,0));
        assertEquals(Quota.AVAILABLE,Quota.of(limits,0,1,1000,1));
        assertFalse(Quota.DAILY_FULL.exhausted());
        assertTrue(Quota.BUDGET_LIMIT.exhausted());
    }
}
