package cn.voicelab.reports.probe;

import cn.voicelab.jobs.probe.ProbeTiming;
import cn.voicelab.jobs.probe.ProbeTiming.Stop;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.regex.Pattern;

/** 旧通话没有结构化越限字段。只读取已存时点与明确的停止提示，不能用已发送分位数代替写前触发值。 */
final class LegacyTiming {
    private LegacyTiming(){}

    // 归档摘要存在时不查大字段。历史页也只返回固定数量的标量，不加载整条逐帧记录或录音。
    static final String PROJECTION="""
        CASE WHEN timing_summary IS NULL AND ended_ms IS NOT NULL THEN (
          SELECT JSON_OBJECT(
            'clock',JSON_EXTRACT(h.detail,'$.timing.clock'),
            'guardMs',JSON_EXTRACT(h.detail,'$.timing.guardMs'),
            'startLagUs',JSON_EXTRACT(h.detail,'$.timing.sentUs[0]'),
            'p95LagUs',JSON_EXTRACT(h.detail,'$.timing.p95LagUs'),
            'p99LagUs',JSON_EXTRACT(h.detail,'$.timing.p99LagUs'),
            'maxLagUs',JSON_EXTRACT(h.detail,'$.timing.maxLagUs'),
            'overGuard',JSON_EXTRACT(h.detail,'$.timing.overGuard'),
            'hangupUs',JSON_EXTRACT(h.detail,'$.timing.hangupUs'),
            'lastUs',JSON_EXTRACT(h.detail,'$.timing.sentUs[last]'),
            'dispatchUs',JSON_EXTRACT(h.detail,CONCAT('$.timing.dispatchUs[',h.sent,']')),
            'eventDetail',CASE WHEN h.delivery='LATE' THEN (
              SELECT JSON_EXTRACT(e.data,'$.detail') FROM vl_probe_event e
              WHERE e.call_id=h.id AND e.kind='LATE' AND JSON_VALID(e.data)
              ORDER BY e.seq LIMIT 1
            ) END)
          FROM vl_probe_call h WHERE h.seq=vl_probe_call.seq AND JSON_VALID(h.detail)
        ) END
        """;
    private static final Pattern NOTICE=Pattern.compile("^(送帧|计划挂断|请求挂断)落后 ([0-9]{1,16}) 微秒");
    private static final long FRAME_US=20_000L;
    private static Long number(JsonNode t,String name){
        var n=t.path(name);
        return n.isIntegralNumber()&&n.canConvertToLong()?n.longValue():null;
    }

    static ProbeTiming read(JsonNode t,String delivery,int sent,int total,String notice){
        String clock=t.path("clock").textValue();
        Integer guard=t.path("guardMs").isIntegralNumber()?t.path("guardMs").intValue():null;
        Integer over=t.path("overGuard").isIntegralNumber()?t.path("overGuard").intValue():null;
        boolean any=sent>0;
        var stop="LATE".equals(delivery)?boundary(t,sent,total,notice,clock,guard):null;
        return new ProbeTiming(clock,guard,any?number(t,"startLagUs"):null,null,
                any?number(t,"p95LagUs"):null,any?number(t,"p99LagUs"):null,any?number(t,"maxLagUs"):null,
                over,number(t,"hangupUs"),null,stop,true,null);
    }

    private static Stop boundary(JsonNode t,int sent,int total,String notice,String clock,Integer guard){
        String message=t.path("eventDetail").asText(notice);
        if(message.contains("送帧完成时已越限")&&sent>0){
            long plan=(sent-1)*FRAME_US;
            Long last=number(t,"lastUs");
            return new Stop("AFTER_WRITE",sent-1,plan,last,last==null?null:last-plan,true,guard,sent,clock);
        }
        var matcher=NOTICE.matcher(message.replaceFirst("^主叫帧已送完，",""));
        if(!matcher.find())return new Stop(null,null,null,null,null,null,guard,sent,clock);
        boolean frame=matcher.group(1).equals("送帧");
        long lag=Long.parseLong(matcher.group(2));
        long plan=(frame?sent:total)*FRAME_US;
        boolean actualBye=matcher.group(1).equals("请求挂断");
        Long at=number(t,actualBye?"hangupUs":"dispatchUs");
        // 写前有两个检查点。没有同值的原始派发时间时，不推断具体子阶段或判定时点。
        if(at==null||at-plan!=lag)at=null;
        String stage=frame?(at!=null?"DISPATCH":null):(actualBye?"BYE":"PLANNED_BYE");
        return new Stop(stage,frame?sent:null,plan,at,lag,frame?false:null,guard,sent,clock);
    }
}
