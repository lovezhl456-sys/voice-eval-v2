package cn.voicelab.reports.probe;

import cn.voicelab.common.Json;
import cn.voicelab.jobs.probe.ProbeTiming;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class LegacyTimingTest {
    @Test void lateDecisionIsNotASentSample(){
        var summary=LegacyTiming.read(Json.parse("""
                {"clock":"DARWIN_DEADLINE","guardMs":20,"maxLagUs":247,"overGuard":0,
                 "dispatchUs":5268377,"eventDetail":"送帧落后 68377 微秒，已停止，未补发"}
                """),"LATE",260,1100,"");
        assertTrue(summary.legacy());
        assertEquals(247L,summary.maxLagUs());
        assertEquals(0,summary.overGuard());
        assertNull(summary.ackToOriginUs());
        assertNull(summary.byeSentUs());
        var stop=summary.stop();
        assertEquals("DISPATCH",stop.stage());
        assertEquals(260,stop.frameIndex());
        assertEquals(5200000L,stop.plannedUs());
        assertEquals(5268377L,stop.decisionUs());
        assertEquals(68377L,stop.lagUs());
        assertFalse(stop.written());
        assertEquals(summary,Json.read(Json.write(summary),ProbeTiming.class));
    }

    @Test void missingOldFieldsCannotBeInventedOrLeakFreeText(){
        var summary=LegacyTiming.read(Json.parse("""
            {"clock":"线路信息","maxLagUs":250,"eventDetail":null}
            """),"LATE",4,10,"送帧落后 23001 微秒，已停止，未补发");
        assertNull(summary.clock());
        assertNull(summary.p99LagUs());
        assertNull(summary.stop().stage());
        assertNull(summary.stop().decisionUs());
        assertEquals(23001L,summary.stop().lagUs());
        var unknown=LegacyTiming.read(Json.parse("{}"),"LATE",2,5,"线路信息");
        assertNull(unknown.stop().written());
        assertNull(unknown.stop().lagUs());
        assertFalse(Json.write(summary).contains("线路信息"));
        assertFalse(Json.write(unknown).contains("线路信息"));
    }

    @Test void writeOverrunUsesPreviousFrameAndLastTime(){
        var stop=LegacyTiming.read(Json.parse("""
            {"maxLagUs":21215,"guardMs":20,"lastUs":19481215}
            """),"LATE",974,1100,"送帧完成时已越限，停止后续主叫").stop();
        assertTrue(stop.written());
        assertEquals("AFTER_WRITE",stop.stage());
        assertEquals(973,stop.frameIndex());
        assertEquals(21215L,stop.lagUs());
    }

    @Test void hangupIsNotAPhantomPacket(){
        var json=Json.parse("""
            {"guardMs":20,"dispatchUs":22027218,"hangupUs":22038130}
            """);
        var check=LegacyTiming.read(json,"LATE",1100,1100,"主叫帧已送完，计划挂断落后 27218 微秒").stop();
        var request=LegacyTiming.read(json,"LATE",1100,1100,"主叫帧已送完，请求挂断落后 38130 微秒").stop();
        assertEquals("PLANNED_BYE",check.stage());
        assertEquals("BYE",request.stage());
        assertEquals(22027218L,check.decisionUs());
        assertEquals(22038130L,request.decisionUs());
        assertNull(check.written());
        assertNull(request.frameIndex());
        assertNull(LegacyTiming.read(json,"COMPLETE",1100,1100,"").stop());
    }
}
