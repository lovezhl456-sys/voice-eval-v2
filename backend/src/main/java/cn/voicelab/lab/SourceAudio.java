package cn.voicelab.lab;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

@Component
public class SourceAudio {
    public record Tracks(short[] caller,short[] assistant,short[] mix,int start,int end,String hash,String scope){}
    private final JdbcTemplate db;
    private final AudioStore audio;
    public SourceAudio(JdbcTemplate db,AudioStore audio){this.db=db;this.audio=audio;}
    public Tracks read(String source,int from,int to){
        require(source!=null && from>=0 && to>=0,"请指定录音与区间");
        short[] l,r,m;
        String scope;
        if(source.startsWith("detail/")){
            var entries=db.queryForList("SELECT payload FROM vl_archive WHERE route=? AND category='通话'",String.class,source);
            require(entries.size()==1,"旧通话不存在");
            var record=Json.parse(entries.get(0));
            int length=(int)Math.ceil(record.path("duration").asDouble()*16000);
            require(length>0&&length<=16000*480,"旧通话时长异常或超过 8 分钟");
            l=new short[length];r=new short[length];scope="V8";
            for(var c:record.path("audio")){
                int start=(int)Math.round(c.path("at").asDouble()*16000);
                short[] x=audio.clip(c.path("hash").asText());
                if(start<0||start>=length)continue;
                int n=Math.min(length-start,x.length);
                if(c.path("to").asDouble()>0)n=Math.min(n,(int)Math.round(c.path("to").asDouble()*16000)-start);
                if(n>0)System.arraycopy(x,0,c.path("side").asText().equals("user")?l:r,start,n);
            }
            m=Audio.mix(l,r);
        }else{
            var list=db.queryForList("""
                 SELECT caller,assistant,mixed,j.scope FROM vl_run r JOIN vl_job j ON r.job_id=j.id
                 WHERE r.id=? AND r.status='DONE'
                 UNION ALL SELECT caller,assistant,mixed,kind FROM vl_lab_job
                 WHERE id=? AND status='COMPLETED' AND kind IN ('MIC','DUPLEX')
                 """,source,source);
            require(list.size()==1,"请选择已完成的通话，缺轨、失败和中断记录不能送审");
            var row=list.get(0);
            require(row.get("mixed")!=null&&row.get("caller")!=null&&row.get("assistant")!=null,"通话不完整");
            scope=row.get("scope").toString();
            l=audio.clip(row.get("caller").toString());r=audio.clip(row.get("assistant").toString());m=audio.clip(row.get("mixed").toString());
            require(Arrays.equals(m,Audio.mix(l,r)),"合听与原始双轨不一致");
        }
        int end=to==0?m.length/16:to;
        require(end<=m.length/16 && end>from && end-from<=180000,"请选择实际录音范围内、最长 180 秒的片段");
        l=Arrays.copyOfRange(Arrays.copyOf(l,m.length),from*16,end*16);
        r=Arrays.copyOfRange(Arrays.copyOf(r,m.length),from*16,end*16);
        m=Arrays.copyOfRange(m,from*16,end*16);
        require(Audio.level(l)>=8 && Audio.level(m)>=8,"客户无声或整段静音，未发送");
        return new Tracks(l,r,m,from,end,Json.digest(List.of(Json.hash(Audio.raw(l)),Json.hash(Audio.raw(r)),Json.hash(Audio.raw(m)),from,end)),scope);
    }
}
