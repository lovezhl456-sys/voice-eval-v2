package cn.voicelab.regression.probe;

import cn.voicelab.common.*;
import cn.voicelab.jobs.probe.ProbePolicy;
import java.time.*;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 每天从窗口起点按墙上时钟推进。缺失时刻跳过，重叠只选较早瞬时。 */
public final class ProbeCalendar {
    public record Rule(String zone,String startDate,String endDate,List<Integer> days,String start,String end,
                       Integer interval,String unit,List<String> times) {}
    public record Slot(long dueMs,long latestMs) {}
    public record Preview(List<Long> next,int candidates24h,int max24h,long reserve24h,String notice) {}
    private final LocalDate first,last;
    private final ZoneId zone;
    private final Set<Integer> days;
    private final LocalTime start;
    private final List<Integer> offsets;
    private final int width;
    public ProbeCalendar(Rule rule){
        require(rule!=null,"请设置时间规则");
        zone=ProbePolicy.zone(rule.zone());
        first=date(rule.startDate());last=date(rule.endDate());
        require(!last.isBefore(first)&&last.isBefore(first.plusDays(366)),"请设置有效日期范围，最多 366 天");
        require(rule.days()!=null&&!rule.days().isEmpty()&&rule.days().stream().allMatch(d->d!=null&&d>=1&&d<=7),"请至少选择一个有效星期");
        days=Set.copyOf(rule.days());
        start=time(rule.start());
        int minutes=time(rule.end()).toSecondOfDay()/60-start.toSecondOfDay()/60;
        width=minutes>0?minutes:minutes+1440;
        var values=new TreeSet<Integer>();
        if("TIMES".equals(rule.unit())){
            require(rule.times()!=null&&!rule.times().isEmpty()&&rule.times().size()<=96,"请填写 1 至 96 个时刻");
            for(String raw:rule.times()){
                int offset=Math.floorMod(time(raw).toSecondOfDay()/60-start.toSecondOfDay()/60,1440);
                require(offset<width,"指定时刻须在允许时段内");
                values.add(offset);
            }
        }else{
            require("MINUTES".equals(rule.unit())||"HOURS".equals(rule.unit()),"间隔单位无效");
            require(rule.interval()!=null&&rule.interval()>0&&rule.interval()<=1440,"请填写正整数间隔");
            int step=rule.interval()*("HOURS".equals(rule.unit())?60:1);
            require(step<=1440,"间隔不超过 24 小时");
            for(int k=0;k<width;k+=step)values.add(k);
        }
        offsets=List.copyOf(values);
    }
    private static LocalDate date(String value){
        try{return LocalDate.parse(value);}catch(Exception e){throw new Problem("请检查起止日期");}
    }
    private static LocalTime time(String value){
        try{if(value!=null&&value.matches("[0-9]{2}:[0-9]{2}"))return LocalTime.parse(value);}
        catch(DateTimeException ignored){}
        throw new Problem("时段须为有效的小时和分钟");
    }
    private static Long instant(ZoneId zone,LocalDateTime at){
        var offsets=zone.getRules().getValidOffsets(at);
        return offsets.isEmpty()?null:at.toInstant(offsets.getFirst()).toEpochMilli();
    }
    public static long once(String zone,String local){
        try{
            Long ms=instant(ProbePolicy.zone(zone),LocalDateTime.parse(local));
            require(ms!=null,"该时区的本地时刻不存在，请另选时间");
            return ms;
        }catch(DateTimeException|NullPointerException e){throw new Problem("请填写完整的日期和时间");}
    }
    private LocalDate day(long ms){return Instant.ofEpochMilli(ms).atZone(zone).toLocalDate();}
    public List<Slot> slots(LocalDate date,long cutoff){
        if(date.isBefore(first)||date.isAfter(last)||!days.contains(date.getDayOfWeek().getValue()))return List.of();
        var base=date.atTime(start);
        long end=Math.min(cutoff,base.plusMinutes(width).atZone(zone).toInstant().toEpochMilli());
        var result=new ArrayList<Slot>();
        for(int minutes:offsets){
            var ms=instant(zone,base.plusMinutes(minutes));
            if(ms!=null&&ms<end)result.add(new Slot(ms,Math.min(ms+30000,end)));
        }
        return result;
    }
    public Slot next(long after,long cutoff){
        if(after>=cutoff)return null;
        LocalDate begin=day(after).minusDays(1);
        for(LocalDate d=begin.isBefore(first)?first:begin;!d.isAfter(last)&&!d.isAfter(day(cutoff));d=d.plusDays(1))
            for(var s:slots(d,cutoff))if(s.dueMs()>after)return s;
        return null;
    }
    public List<Slot> between(long after,long until,long cutoff){
        LocalDate begin=day(after).minusDays(1);
        var result=new ArrayList<Slot>();
        for(LocalDate d=begin.isBefore(first)?first:begin;!d.isAfter(last)&&!d.isAfter(day(until));d=d.plusDays(1))
            for(var slot:slots(d,cutoff))if(slot.dueMs()>after&&slot.dueMs()<=until)result.add(slot);
        return result;
    }
    public Preview preview(long now,ProbePolicy.Limits cap,long cost,ProbeQueueUsage used){
        long cutoff=cap.expiresMs(),horizon=now+86400000L;
        int candidates=0,possible=0;
        var next=new ArrayList<Long>();
        var daily=new HashMap<>(used.daily());
        long budget=cap.budgetMicros()-used.amount();
        int remaining=cap.total()-used.count();
        LocalDate begin=day(now).minusDays(1);
        for(LocalDate d=begin.isBefore(first)?first:begin;!d.isAfter(last)&&!d.isAfter(day(cutoff));d=d.plusDays(1)){
            if(d.isAfter(day(horizon))&&(next.size()==3||remaining<=0||budget<cost))break;
            for(var s:slots(d,cutoff)){
                if(s.dueMs()<=now)continue;
                boolean soon=s.dueMs()<horizon;
                if(soon)candidates++;
                var actualDay=day(s.dueMs());
                if(daily.getOrDefault(actualDay,0)>=cap.daily()||remaining<=0||budget<cost)continue;
                if(next.size()<3)next.add(s.dueMs());
                if(soon)possible++;
                daily.merge(actualDay,1,Integer::sum);
                remaining--;budget-=cost;
            }
        }
        String reason=!next.isEmpty()?"":cutoff<=now?"授权已截止":remaining<=0?"累计次数已用完":
                budget<cost?"预留上限不足":"有效期或允许时段内没有可执行时点";
        return new Preview(next,candidates,possible,cost*possible,reason);
    }
    public record ProbeQueueUsage(int count,long amount,Map<LocalDate,Integer> daily) {
        public static ProbeQueueUsage none(){return new ProbeQueueUsage(0,0,Map.of());}
    }
}
