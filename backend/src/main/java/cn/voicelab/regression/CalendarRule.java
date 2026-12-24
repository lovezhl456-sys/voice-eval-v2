package cn.voicelab.regression;

import cn.voicelab.common.Problem;
import java.time.*;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 一天最多一个触发点。夏令时重叠选第一次，跳时按当地时间向后顺延。 */
public record CalendarRule(String frequency, String zone, String time, int weekday, Long until) {
    static final CalendarRule ONCE=new CalendarRule("MANUAL","UTC","00:00",1,null);

    CalendarRule checked(){
        require(frequency!=null && Set.of("MANUAL","DAILY","WEEKLY").contains(frequency),"请选择手动、每天或每周");
        if(frequency.equals("MANUAL"))return ONCE;
        require(weekday>=1&&weekday<=7&&zone!=null&&zone.length()<=64&&time!=null&&time.matches("[0-9]{2}:[0-9]{2}"),
                "请填写有效的时区、星期和运行时间");
        try{ ZoneId.of(zone);LocalTime.parse(time); }
        catch(DateTimeException e){throw new Problem("运行时间或时区无效");}
        return this;
    }
    Long next(long after){
        if(frequency.equals("MANUAL"))return null;
        ZoneId tz=ZoneId.of(zone);
        LocalDate start=Instant.ofEpochMilli(after).atZone(tz).toLocalDate();
        for(int k=0;k<=7;k++){
            LocalDate day=start.plusDays(k);
            if(frequency.equals("WEEKLY")&&day.getDayOfWeek().getValue()!=weekday)continue;
            long millis=day.atTime(LocalTime.parse(time)).atZone(tz).toInstant().toEpochMilli();
            if(millis>after)return until!=null&&millis>until?null:millis;
        }
        return null;
    }
    List<Long> preview(long now){
        var list=new ArrayList<Long>();
        for(int i=0;i<3;i++){
            var n=next(now);
            if(n==null)break;
            list.add(n);now=n;
        }
        return list;
    }
}
