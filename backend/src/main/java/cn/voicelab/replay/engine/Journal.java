package cn.voicelab.replay.engine;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.control.MediaObserver;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static cn.voicelab.replay.engine.Trial.*;
import static cn.voicelab.replay.model.Scene.*;

/**
 * 只为主动开启记录的合成回环和虚拟会话创建。单写者为当前会话临界区。
 * 旁路只登记数值和受控清单的序号。上行写出线程只增加一个原子数。
 */
public final class Journal implements MediaObserver {
    public static final int CAPACITY=12288;
    private final List<Wire.Message> messages;
    private final boolean real;
    private final int limit;
    private final long start;
    private final AtomicInteger uplink=new AtomicInteger();
    private int queued;
    private final List<Share> frameParts=new ArrayList<>();
    private final Set<Integer> open=new HashSet<>();
    private final List<Step> steps;
    private final List<Ingress> received=new ArrayList<>();
    private PlayoutMeter meter;
    private int total,frame,turn=1,generation,position,peak,peakFrame,flight,frames;
    private Phase stage=Phase.BEFORE;
    private boolean mismatch,sawPacket;
    private Integer firstPacket,firstWrite,empty,recovered;
    private Long time(){return real?(System.nanoTime()-start)/1000:null;}
    public Journal(List<Wire.Message> input,boolean real,int limit){
        if(limit<1||limit>CAPACITY)throw new IllegalArgumentException("过程容量无效");
        this.limit=limit;this.real=real;this.messages=input;
        steps=new ArrayList<>(Math.min(limit,1024));
        start=System.nanoTime();
    }
    public void attach(PlayoutMeter meter){this.meter=Objects.requireNonNull(meter);}
    @Override public void begin(int mediaMs){frame=mediaMs/20;stage=Phase.BEFORE;}
    @Override public void queued(){queued++;}
    public int upQueued(){return queued;}
    @Override public void sent(){uplink.incrementAndGet();}
    public int uplink(){return uplink.get();}
    @Override public void portion(int owner,int n){
        if(total<limit)frameParts.add(new Share(owner,n));
    }
    @Override public void taken(short[] pcm){
        stage=Phase.IN_FLIGHT;
        var b=meter.current();
        var why="";
        if(b.inFlight()==0){
            why=!sawPacket?"LEADING":open.isEmpty()?"FINISHED":"WAITING";
            if(empty==null&&"WAITING".equals(why))empty=frame;
        }else if(empty!=null&&recovered==null)recovered=frame;
        record("TAKE",null,0,b,why,true,time());
        frameParts.clear();
    }
    @Override public void committed(int samples){
        var b=meter.current();
        if(firstWrite==null&&b.written()>0)firstWrite=frame;
        frames++;
        stage=Phase.AFTER;
        record("WRITE",null,0,b,"",true,time());
    }
    @Override public void message(JsonNode packet,int fragments,boolean ok){
        // TCP / WebSocket 在同一方向有序。只承认与预编译清单逐字段相等的完整消息。
        Long at=time();
        while(position<messages.size()&&messages.get(position).body()==null)position++;
        if(position==messages.size()||!packet.equals(messages.get(position).body())){
            mismatch=true;record("UNMATCHED",null,fragments,meter.current(),"",false,at);return;
        }
        var m=messages.get(position++);
        arrive(m.delivery(),fragments,ok,at);
    }
    public void virtual(Delivery delivery,boolean accepted){
        arrive(delivery,delivery.event().fragment()?2:1,accepted,null);
    }
    private void arrive(Delivery d,int fragments,boolean ok,Long at){
        var event=d.event();
        if(event.kind()==Kind.TURN)turn=event.turn();
        generation=event.generation();
        if(ok)switch(event.kind()){
            case START -> open.add(generation);
            case DONE,REPLACE,CANCEL -> open.remove(generation);
            case CLEAR -> {if(generation==0)open.clear();else open.remove(generation);}
            case AUDIO -> {sawPacket=true;if(firstPacket==null)firstPacket=frame;}
            default -> { }
        }
        if(total<limit&&received.size()<4096)
            received.add(new Ingress(d.sequence(),frame,stage,fragments,at,ok,event.moved(frame,stage)));
        record(event.kind().name(),d,fragments,meter.current(),"",ok,at);
    }
    private void record(String action,Delivery d,int pieces,PlayoutMeter.Balance b,String why,boolean ok,Long elapsed){
        if(b.pending()>peak){peak=(int)b.pending();peakFrame=frame;}
        flight=Math.max(flight,(int)b.inFlight());
        if(++total>limit)return;
        int size=d==null?0:d.event().samples();
        int converted=0;
        if(d!=null&&d.event().packet()){
            long old=steps.isEmpty()?0:steps.getLast().balance().enqueued();
            converted=(int)(b.enqueued()-old);
        }
        var shares=action.equals("TAKE")?List.copyOf(frameParts):List.<Share>of();
        steps.add(new Step(total,frame,stage,action,turn,generation,d==null?0:d.sequence(),d==null?0:d.packet(),
                size,converted,pieces,elapsed,b,meter.padding(),shares,why,ok));
    }
    public Trial.Detail finish(Plan plan,cn.voicelab.evaluation.Observation observation,short[] pcm,Transport wire,String failure){
        var snapshot=meter.snapshot();
        if(snapshot!=null)record("SEAL",null,0,snapshot.total(),"",true,time());
        int omitted=total-steps.size();
        Set<Integer> seen=new HashSet<>();
        for(var event:received)seen.add(event.seq());
        var ignored=plan.actual().stream().filter(d->!seen.contains(d.sequence())).map(Delivery::sequence).toList();
        var gaps=new ArrayList<String>();
        if(mismatch)gaps.add("接收内容与合成清单不符");
        if(omitted>0)gaps.add("过程记录已达上限，后续事件缺失");
        if(snapshot==null)gaps.add("没有形成有效采集截点");
        if(observation!=null&&observation.trace()!=null&&(observation.trace().dropped()>0||observation.trace().legacyDropped()>0))
            gaps.add("原追踪有丢弃，按保留的媒体记录核对");
        if(wire!=null){
            if(wire.gaps()>0||wire.received()!=wire.enqueued()||wire.written()!=wire.enqueued())gaps.add("本机上行未核实收齐");
            if(!wire.terminal())gaps.add("本机源未收到关闭请求");
            if(Boolean.FALSE.equals(wire.acknowledged()))gaps.add("未收到关闭确认");
            if(wire.sent().stream().anyMatch(s->!seen.contains(s.seq())))gaps.add("源已发出但未在采集窗口内核实接收");
            if(!wire.failure().isEmpty()&&!wire.failure().equals(failure))gaps.add(wire.failure());
        }
        if(!failure.isEmpty())gaps.add("工程故障 "+failure+"，只核对已保留的区间");
        var review=Audit.check(steps,received,pcm,snapshot,omitted);
        if(!review.isEmpty())gaps.add("独立样点核算发现差异");
        String scope=snapshot==null?"NONE":omitted>0||mismatch||!failure.isEmpty()||real&&!gaps.isEmpty()?"LISTEN":
            snapshot.transport()==PlayoutMeter.Transport.QUEUE?"QUEUE":"PROTOCOL";
        Integer voice=null;
        if(observation!=null)for(var e:observation.events())if(e.type().equals("output.first")){voice=e.ms()/20;break;}
        var summary=new Summary(1,frames,peak,peakFrame,flight,firstPacket,firstWrite,voice,empty,recovered,
                total,omitted,omitted>0?limit+1:null,omitted>0?total:null,scope,List.copyOf(gaps),
                Audit.pcmHash(pcm),Audit.stepsHash(steps),Audit.resultHash(observation,snapshot),
                observation==null?"ERROR":observation.verdict(),snapshot==null?null:snapshot.cause(),
                snapshot==null?null:snapshot.total(),snapshot==null?null:snapshot.padding(),
                observation==null?null:observation.firstMs(),snapshot==null?null:snapshot.endMs());
        return new Detail(1,plan,summary,List.copyOf(steps),List.copyOf(received),snapshot,observation,wire,
                review,ignored,failure);
    }
}
