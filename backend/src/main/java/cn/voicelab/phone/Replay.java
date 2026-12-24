package cn.voicelab.phone;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import java.util.*;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

// 不建立网络连接。用 RTP 采样时钟还原音轨，按到达时间和缓冲截止时刻判断丢失。
@Service
public class Replay {
    public record Settings(int stream,int lossPct,int jitterMs,int bufferMs,long seed){}
    public record Trace(int number,int seq,int sendMs,int capturedMs,int arrivalMs,int deadlineMs,String state){}
    public record Track(short[] reference,short[] received,List<Trace> packets,int gaps,int lost,int late,
                        int duplicate,int reordered,int recovered,int p95){}
    private final AudioStore audio;
    public Replay(AudioStore audio){this.audio=audio;}
    public Map<String,Object> simulate(byte[] data,Settings config){
        require(config.lossPct()>=0&&config.lossPct()<=100&&config.jitterMs()>=0&&config.jitterMs()<=3000&&
                config.bufferMs()>=0&&config.bufferMs()<=5000,"请核对丢包率、抖动和缓冲时间");
        var streams=Capture.read(data);
        require(config.stream()>=0&&config.stream()<streams.size(),"所选流不存在");
        var packets=streams.get(config.stream());
        var t=play(packets,config);
        var out=new LinkedHashMap<String,Object>();
        out.put("sourceHash",Json.hash(data));out.put("settings",config);out.put("packets",t.packets());
        out.put("streams",streams.stream().map(s->Map.of("codec",s.get(0).pt()==0?"PCMU":"PCMA","count",s.size())).toList());
        out.put("gaps",t.gaps());out.put("lost",t.lost());out.put("late",t.late());out.put("duplicate",t.duplicate());
        out.put("reordered",t.reordered());out.put("recovered",t.recovered());out.put("p95",t.p95());
        out.put("reference",audio.save(t.reference()));out.put("received",audio.save(t.received()));return out;
    }
    static Track play(List<Capture.Packet> packets,Settings settings){
        var first=packets.get(0);
        require(packets.size()<=24000,"请将单路裁剪至 24000 包以内");
        int earliest=0,end=0;
        for(var packet:packets){
            int offset=(int)(packet.timestamp()-first.timestamp());
            require(Math.abs((long)offset)<=960000&&Math.abs(packet.micros()-first.micros())<=180000000,"单路最长 120 秒，请选择连续通话");
            earliest=Math.min(earliest,offset);end=Math.max(end,offset+packet.samples().length);
        }
        require(end-earliest<=960000,"请将单路媒体裁剪到 120 秒以内");
        var reference=new short[end-earliest];var received=new short[reference.length];
        var trace=new ArrayList<Trace>();
        var ids=new HashSet<Integer>();
        var random=new Random(settings.seed());
        int lost=0,late=0,dup=0,order=0,recovered=0,maxSeq=0,minSeq=0;
        var variation=new ArrayList<Integer>();
        var arrivals=new TreeMap<Integer,List<Trace>>();
        for(var p:packets){
            int seq=(short)(p.seq()-first.seq());
            int offset=(int)(p.timestamp()-first.timestamp());
            int sent=offset/8,captured=(int)Math.round((p.micros()-first.micros())/1000d);
            int arrival=captured+random.nextInt(2*settings.jitterMs()+1)-settings.jitterMs();
            int deadline=sent+settings.bufferMs();
            String state;
            if(!ids.add(seq)){state="重复";dup++;}
            else{
                maxSeq=Math.max(maxSeq,seq);minSeq=Math.min(minSeq,seq);
                if(random.nextInt(100)<settings.lossPct()){state="模拟丢失";lost++;}
                else if(arrival>deadline){state="到达过晚";late++;}
                else state="接收";
                for(int i=0;i<p.samples().length;i++){
                    int pos=offset-earliest+i;
                    reference[pos]=G711.decode(p.samples()[i],p.pt());
                    if(state.equals("接收"))received[pos]=reference[pos];
                }
                if(!state.equals("模拟丢失"))variation.add(Math.abs(arrival-sent));
            }
            var row=new Trace(trace.size()+1,p.seq(),sent,captured,arrival,deadline,state);
            trace.add(row);
            if(!state.equals("重复")&&!state.equals("模拟丢失"))arrivals.computeIfAbsent(arrival,k->new ArrayList<>()).add(row);
        }
        int high=Integer.MIN_VALUE;
        for(var group:arrivals.values())for(var item:group){
            int seq=(short)(item.seq()-first.seq());
            if(seq<high){order++;if(item.state().equals("接收"))recovered++;}
            high=Math.max(high,seq);
        }
        Collections.sort(variation);
        int p95=variation.isEmpty()?-1:variation.get((int)Math.ceil(.95*variation.size())-1);
        return new Track(Audio.convert(reference,8000,16000),Audio.convert(received,8000,16000),
                trace,maxSeq-minSeq+1-ids.size(),lost,late,dup,order,recovered,p95);
    }
}
