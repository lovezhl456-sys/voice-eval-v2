package cn.voicelab.regression.probe;

import cn.voicelab.common.Problem;
import cn.voicelab.jobs.probe.ProbePolicy.Limits;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ProbeCalendarTest {
    private static final List<Integer> WORK=List.of(1,2,3,4,5);
    private static final List<Integer> ALL=List.of(1,2,3,4,5,6,7);
    private static final String CN="Asia/Shanghai";
    private static final String US="America/New_York";
    private static long at(String s){return ProbeCalendar.once(CN,s);}
    private static LocalDate date(String s){return LocalDate.parse(s);}
    private static ProbeCalendar rule(String zone,List<Integer> days,String start,String end,int count,String unit,String... times){
        return new ProbeCalendar(new ProbeCalendar.Rule(zone,"2026-01-01","2026-12-31",days,start,end,count,unit,List.of(times)));
    }
    @Test void workingDaysAndIndependentWatermark(){
        var c=rule(CN,WORK,"09:00","18:00",15,"MINUTES");
        var slots=c.slots(date("2026-12-30"),Long.MAX_VALUE);
        assertEquals(36,slots.size());
        assertEquals(at("2026-12-30T17:45"),slots.getLast().dueMs());
        assertEquals(at("2026-12-30T09:00"),slots.getFirst().dueMs());
        assertTrue(c.slots(date("2026-12-26"),Long.MAX_VALUE).isEmpty());
        long start=at("2026-12-30T08:59");
        for(var s:slots){
            assertEquals(s,c.next(start,Long.MAX_VALUE));
            assertEquals(30000,s.latestMs()-s.dueMs());
            start=s.dueMs();
        }
        var p=c.preview(at("2026-12-30T08:59"),new Limits(10,50,150,at("2026-12-31T18:00")),3,ProbeCalendar.ProbeQueueUsage.none());
        assertEquals(36,p.candidates24h());assertEquals(10,p.max24h());assertEquals(30,p.reserve24h());
        assertEquals(slots.subList(0,3).stream().map(ProbeCalendar.Slot::dueMs).toList(),p.next());
    }
    @Test void perMinuteCapAndHoursAndExplicitTimes(){
        var c=rule(CN,ALL,"09:00","18:00",1,"MINUTES");
        var limit=new Limits(1,8,800,at("2026-12-31T11:00"));
        var used=new ProbeCalendar.ProbeQueueUsage(1,100,Map.of(date("2026-12-28"),1));
        long now=at("2026-12-28T10:32");
        var p=c.preview(now,limit,100,used);
        assertEquals(List.of(at("2026-12-29T09:00"),at("2026-12-30T09:00"),at("2026-12-31T09:00")),p.next());
        assertEquals(1,p.max24h());
        assertEquals(at("2026-12-28T10:33"),c.preview(now,limit,100,ProbeCalendar.ProbeQueueUsage.none()).next().getFirst());
        assertTrue(c.preview(now,new Limits(3,99,199,limit.expiresMs()),100,used).next().isEmpty());
        var d=rule(CN,ALL,"09:00","18:00",2,"HOURS");
        assertEquals(5,d.slots(date("2026-12-29"),limit.expiresMs()).size());
        var specific=rule(CN,ALL,"09:00","18:00",0,"TIMES","10:00","10:00","16:00");
        assertEquals(2,specific.slots(date("2026-12-29"),limit.expiresMs()).size());
    }
    @Test void midnightStartDayAndExpiry(){
        var c=rule(CN,List.of(3),"23:45","01:00",20,"MINUTES");
        long start=at("2026-12-30T23:40");
        long cut=at("2026-12-31T00:25");
        assertEquals(List.of(at("2026-12-30T23:45"),at("2026-12-31T00:05")),
          c.between(start,cut,cut).stream().map(ProbeCalendar.Slot::dueMs).toList());
        assertEquals(c.next(start,cut),c.next(start-60000,cut));
        assertEquals(at("2026-12-31T00:05"),c.next(at("2026-12-31T00:00"),cut).dueMs());
        assertEquals(cut-1200000+5000,c.next(at("2026-12-31T00:00"),cut-1200000+5000).latestMs());
        assertEquals(2,c.preview(start,new Limits(1,10,10,cut),1,ProbeCalendar.ProbeQueueUsage.none()).max24h());
    }
    @Test void localDstGapAndFirstFold(){
        var c=rule(US,ALL,"00:00","04:00",30,"MINUTES");
        assertEquals(6,c.slots(date("2026-03-08"),Long.MAX_VALUE).size());
        assertEquals(8,c.slots(date("2026-11-01"),Long.MAX_VALUE).size());
        assertThrows(Problem.class,()->ProbeCalendar.once(US,"2026-03-08T02:30"));
        assertEquals(Instant.parse("2026-11-01T05:30:00Z").toEpochMilli(),ProbeCalendar.once(US,"2026-11-01T01:30"));
        assertThrows(Problem.class,()->rule(CN,WORK,"09:00","18:00",0,"MINUTES"));
        assertThrows(Problem.class,()->rule(CN,WORK,"09:00","18:00",0,"TIMES","18:00"));
    }
}
