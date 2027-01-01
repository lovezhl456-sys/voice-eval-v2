package cn.voicelab.reports.probe;

import cn.voicelab.common.*;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 筛选、上界与翻页签名。导出忽略展示页位置，但沿用同一组条件和同一上界。 */
record CallScope(String where,List<Object> args,long bound,int limit,String cursor,String locate,int fallback,String scope) {
    static final String ATTENTION="(ended_ms IS NOT NULL AND (delivery<>'COMPLETE' OR observation<>'VOICE' OR recording<>'READY' OR notice<>''))";
    static final String DEFINITION="probe-v1 · 接通含 2xx 协商失败，在途另列。完整送帧按媒体已终结通话统计。跳过与未发出见运行日志。"+
            "dialLagMs 为实际拨出减原定时点。timing 时点相对媒体起点，Us 单位为微秒，Ms 单位为毫秒。"+
            "实发统计包含已写出的失败前缀，stop 为保护事件。frameIndex 从 0 开始，挂断或未知时为空。legacy 标记旧记录。coverage 按实发槽列已收和缺口，decoded 含超出实发前缀的解码帧。PARTIAL_SILENT 仅表示已收片段无声。";
    private static final Map<String,String> FILTERS=Map.ofEntries(
        Map.entry("id","id"),Map.entry("requestId","request_id"),Map.entry("planId","plan_id"),Map.entry("kind","kind"),
        Map.entry("targetId","target_id"),Map.entry("ip","ip"),Map.entry("port","port"),Map.entry("ext","extension"),
        Map.entry("uri","uri"),Map.entry("flowId","flow_id"),Map.entry("flowRevision","flow_rev"),
        Map.entry("result","result"),Map.entry("delivery","delivery"),Map.entry("observation","observation"),
        Map.entry("recording","recording"),Map.entry("codec","codec"));
    static long number(String value){
        try{long n=Long.parseLong(value);if(n>=0)return n;}catch(NumberFormatException ignored){}
        throw new Problem("筛选数字、时间或游标无效");
    }

    static CallScope parse(Map<String,String> input,long latest){
        var q=new TreeMap<String,String>();
        input.forEach((k,v)->{if(v!=null&&!v.isBlank()){require(v.length()<=256,"筛选条件过长");q.put(k,v.strip());}});
        String cursor=q.remove("cursor"),locate=q.remove("locate");
        int fallback=(int)Math.min(Integer.MAX_VALUE,number(q.getOrDefault("fallback","0")));
        q.remove("fallback");
        require(cursor==null||locate==null,"游标和定位编号不能同时使用");
        long bound=q.containsKey("upper")?number(q.remove("upper")):latest;
        int limit=q.containsKey("limit")?(int)Math.min(200,number(q.remove("limit"))):10;
        require(limit>0,"每页数量须大于零");
        String scope=Json.digest(List.of(q,bound,limit));
        var where=new StringBuilder(" FROM vl_probe_call WHERE seq<=?");
        var args=new ArrayList<Object>();args.add(bound);
        for(var entry:q.entrySet()){
            String k=entry.getKey(),v=entry.getValue();
            if(FILTERS.containsKey(k)){
                where.append(" AND ").append(FILTERS.get(k)).append("=?");
                args.add(k.equals("port")||k.equals("flowRevision")?number(v):v);
            }else if(k.equals("q")){
                boolean prefix=v.matches("[0-9a-fA-F]{6,8}");
                where.append(" AND (LOCATE(?,target_name)>0 OR LOCATE(?,title)>0 OR LOCATE(?,uri)>0 OR ");
                where.append(prefix?"id LIKE ?":"id=?").append(" OR request_id=? OR plan_id=?)");
                Collections.addAll(args,v,v,v,prefix?v.toLowerCase(Locale.ROOT)+"%":v,v,v);
            }else if(k.equals("from")||k.equals("until")){
                where.append(k.equals("from")?" AND started_ms>=?":" AND started_ms<?");args.add(number(v));
            }else if(k.equals("attention"))where.append(" AND ").append(ATTENTION);
            else if(k.equals("lateOnly")&&v.equals("1"))where.append(" AND delivery='LATE'");
            else if(k.equals("connected"))where.append(" AND connected_ms IS NOT NULL");
            else if(k.equals("hasAudio"))where.append("1".equals(v)?" AND recording IN ('READY','PARTIAL')":" AND recording IN ('NONE','FAILED')");
            else throw new Problem("不支持的筛选条件");
        }
        return new CallScope(where.toString(),List.copyOf(args),bound,limit,cursor,locate,fallback,scope);
    }
}
