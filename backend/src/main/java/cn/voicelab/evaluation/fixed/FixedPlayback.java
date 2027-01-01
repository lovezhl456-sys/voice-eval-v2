package cn.voicelab.evaluation.fixed;

import cn.voicelab.common.*;
import cn.voicelab.audio.Audio;
import cn.voicelab.control.Clock;
import cn.voicelab.library.probe.ProbeFlows.Loaded;
import cn.voicelab.phone.FixedDial;
import cn.voicelab.phone.ReceiveTrace;
import static cn.voicelab.evaluation.fixed.TimingStop.Stage.*;
import cn.voicelab.systems.probe.OutboundRoute;
import java.util.*;
import java.util.concurrent.*;
import java.io.IOException;

/** 媒体线程与数据库分离。唯一的同步确认操作在首个网络副作用之前。 */
public final class FixedPlayback implements FixedDial.Observer {
    public record Signal(String kind,String detail,long atMs,Integer frame,Long mediaUs,TimingStop stop) {
        public Signal(String kind,String detail,long atMs,Integer frame,Long mediaUs){
            this(kind,detail,atMs,frame,mediaUs,null);
        }
    }
    public record Progress(String phase,Long dialMs,Long connectedMs,Long originMs,int sent,int total,
                           FixedDial.Reception rx,Integer nextAtMs,Integer currentStep,long updatedMs) {}
    public record ReceiptTrace(long[] prepareNs,long[] pcmUs,long[] payloadUs,long[] writeCpuNs) {}
    public record TimerTrace(long calibrationNs,int[] waits,long[] enteredUs,long[] returnedUs,long[] resumedUs,
                             int[] selections,long[] selectedUs,long[] selectReturnedUs,int javaPriority) {}
    public record Timing(long[] sentUs,long[] arrivalUs,long maxLagUs,long p95LagUs,int overGuard,int guardMs,
                         Long hangupUs,String pcmHash,String payloadHash,int ssrc,int firstSequence,int timestamp,
                         Integer firstIncomingSequence,String clock,long p99LagUs,long[] wakeUs,long[] readyUs,
                         long[] dispatchUs,long[] handedOffUs,Long startLagUs,Long ackToOriginUs,Long byeSentUs,
                         long[] receiveUs,long[] observeUs,long[] beforeWriteUs,ReceiveTrace rxTrace,TimingStop stop,TimerTrace timer,ReceiptTrace receipts) {}
    public record Report(Long originMs,FixedDial.Reception rx,Timing timing,Observations.Check checks,
                         String release,String endedBy) {}
    public record Result(String result,String delivery,String observation,String notice,long endedMs,
                         Report report,short[] caller,short[] remote) {}

    private final OutboundRoute route;
    private final Loaded flow;
    private final Runnable before;
    private final Queue<Signal> events=new ArrayBlockingQueue<>(384);
    private volatile boolean stop;
    private volatile Progress progress;
    private volatile Long dial,connected,originMs;
    private volatile int sent;
    private volatile long origin;
    private long acknowledged;
    private TimingStop failure;
    private volatile String phase="PREPARING";
    private volatile Long hangupUs;
    private volatile boolean overflow;
    private boolean byeFailed;
    private final java.util.concurrent.atomic.AtomicReference<Signal> pendingLate=
            new java.util.concurrent.atomic.AtomicReference<>();
    private String notice="";
    private volatile Long endedAt;
    private volatile String firstEnd;
    private final long[] sentUs;
    private final FrameCadence cadence;

    public FixedPlayback(OutboundRoute route,Loaded flow,Runnable before){
        this.route=route;this.flow=flow;this.before=before;
        Clock.prepareFixedFrames();
        sentUs=new long[flow.version().manifest().frames()];
        cadence=new FrameCadence(sentUs.length);
        progress=new Progress(phase,null,null,null,0,sentUs.length,null,null,null,System.currentTimeMillis());
    }
    @Override public void beforeInvite(){before.run();}
    public boolean stop(){return stop||Thread.currentThread().isInterrupted();}
    public void stopNow(){stop=true;}
    public Progress progress(){
        var p=progress;
        if(p.dialMs()==null||p.connectedMs()!=null||!Set.of("DIALING","RINGING","STOPPING").contains(p.phase()))return p;
        return new Progress(p.phase(),p.dialMs(),null,null,0,p.total(),null,p.nextAtMs(),null,System.currentTimeMillis());
    }
    public List<Signal> drain(){
        var list=new ArrayList<Signal>();
        Signal s;while((s=events.poll())!=null)list.add(s);
        Signal protection=pendingLate.getAndSet(null);
        if(protection!=null)list.add(protection);
        if(overflow){list.add(new Signal("SIGNAL_GAPS","信令事件超过缓冲容量",System.currentTimeMillis(),sent,null));overflow=false;}
        return list;
    }
    public void signal(String type,String detail){
        long now=System.currentTimeMillis();
        Long us=origin==0?null:(System.nanoTime()-origin)/1000;
        if(type.equals("REMOTE_BYE")||type.equals("BYE")){
            synchronized(this){if(firstEnd==null)firstEnd=type.equals("REMOTE_BYE")?"REMOTE":"LOCAL";}
        }
        if(type.equals("BYE_OK")&&endedAt==null)endedAt=now;
        switch(type){
            case "INVITE"->{dial=now;phase="DIALING";}
            case "RINGING"->phase="RINGING";
            case "ACK"->acknowledged=System.nanoTime();
            case "ANSWER"->{connected=now;phase="ANSWERED";}
            case "BYE"->{hangupUs=us;phase="CLOSING";}
            case "REMOTE_BYE"->phase="CLOSING";
            case "SDP_ERROR","REJECTED"->notice=detail;
            case "MEDIA"->phase="MEDIA";
            case "CANCEL_PENDING","CANCEL"->phase="STOPPING";
        }
        var event=new Signal(type,detail,now,us==null?null:sent,us,"LATE".equals(type)?failure:null);
        if(!events.offer(event)){
            if(event.stop()!=null)pendingLate.set(event);
            overflow=true;
        }
        if(origin==0)snapshot(null);
    }
    private void snapshot(FixedDial.Reception rx){
        Integer next=null,step=null;
        for(var s:flow.version().manifest().segments())if(s.type().equals("PLAY")){
            if(sent>s.from()&&sent<=s.until())step=s.index();
            if(s.from()>=sent){next=s.from()*20;break;}
        }
        progress=new Progress(phase,dial,connected,originMs,sent,sentUs.length,rx,next,step,System.currentTimeMillis());
    }
    public Result execute(){
        String result="NOT_SENT";
        FixedDial channel;
        try{channel=new FixedDial(route,flow.pcm(),this);}
        catch(IOException e){throw new Problem("本机媒体或信令端口不可用，未拨出");}
        try(channel){
            result=channel.dial();
            if(result.equals("CONNECTED"))result=play(channel);
        }catch(Problem ex){
            if(dial==null)throw ex;
            result="MEDIA_ERROR";notice=ex.getMessage();signal("MEDIA_ERROR",notice);
        }catch(IOException|CancellationException e){
            result=dial==null?"UNKNOWN":"MEDIA_ERROR";
            notice=dial==null?"拨出结果待核":"电话媒体中断";
            signal("IO_ERROR",notice);
        }
        // 最后一次定时检查通过后，实际发起 BYE 仍可能因抢占迟到，不能把这种通话列为按时完成。
        Long byeSent=channel.byeSent()==0||origin==0?null:(channel.byeSent()-origin)/1000;
        if("COMPLETED".equals(result)&&hangupUs!=null){
            long actualBye=byeSent==null?hangupUs:byeSent;
            if(overLimit(actualBye,sentUs.length,route.line().guardMs()))result=late(BYE,actualBye);
        }
        if(failure!=null)result="LATE";
        if(byeFailed&&"COMPLETED".equals(result)){result="MEDIA_ERROR";notice="未能写出挂断请求";}
        if(channel.receiveFailed()){
            signal("RECEIVE_ERROR","收音中断，接收证据可能不全");
            if("COMPLETED".equals(result)){result="MEDIA_ERROR";notice="收音中断，接收证据可能不全";}
        }
        long ended=endedAt==null?System.currentTimeMillis():endedAt;
        var capture=channel.capture();
        var rx=capture.rx();
        if(origin!=0)observe(rx);
        long[] actual=Arrays.copyOf(sentUs,sent),lag=new long[sent];
        int over=0;
        for(int i=0;i<sent;i++){
            lag[i]=actual[i]-i*20000L;
            if(lag[i]>=route.line().guardMs()*1000L)over++;
        }
        Arrays.sort(lag);
        var caller=capture.caller();
        if(caller.length!=sent*320)throw new IllegalStateException("实发样点数与发送时钟不符");
        var timing=new Timing(actual,capture.arrivalUs(),sent==0?0:lag[sent-1],sent==0?0:lag[(int)Math.ceil(sent*.95)-1],
                over,route.line().guardMs(),hangupUs,Json.hash(Audio.raw(caller)),capture.payloadHash(),capture.ssrc(),
                capture.sequence(),capture.timestamp(),capture.firstIncomingSequence(),cadence.clock(),
                sent==0?0:lag[(int)Math.ceil(sent*.99)-1],cadence.wake(),cadence.ready(),cadence.dispatch(),cadence.handedOff(),
                sent==0?null:actual[0],acknowledged==0||origin==0?null:(origin-acknowledged)/1000,byeSent,
                cadence.receive(),cadence.observe(),cadence.beforeWrite(),channel.trace(),failure,cadence.timer(),cadence.receipts());
        var checks=Observations.measure(flow.version().manifest(),caller,capture.remote(),capture.arrivalUs(),actual,hangupUs!=null);
        // 乱序补入的更早接收槽可能改变首个重叠点。封存后按两条实轨只记一次。
        if(checks.firstBothMs()!=null)signal("BOTH_VOICE",checks.firstBothMs()+" ms");
        String delivery=result.equals("LATE")||over>0?"LATE":sent==0?"NOT_STARTED":
            result.equals("STOPPED")?"STOPPED":sent==sentUs.length&&result.equals("COMPLETED")?"COMPLETE":"PARTIAL";
        String observation=sent==0?"UNKNOWN":rx.packets()==0?rx.untrusted()>0?"UNTRUSTED":"NO_RTP":
                rx.decoded()==0?"UNDECODABLE":rx.firstVoiceMs()==null?
                (checks.gaps().isEmpty()?"SILENT":"PARTIAL_SILENT"):
                checks.firstBothMs()!=null?"OVERLAP":"VOICE";
        var report=new Report(originMs,rx,timing,checks,connected==null?"NA":channel.released()?"CONFIRMED":"UNKNOWN",
                firstEnd==null?"NONE":firstEnd);
        if("UNKNOWN".equals(report.release()))notice=(notice.isEmpty()?"":notice+"，")+"拆线结果待核";
        phase="ARCHIVING";snapshot(rx);
        return new Result(result,delivery,observation,notice,ended,report,caller,capture.remote());
    }
    static boolean overLimit(long elapsedUs,int index,int guardMs){
        return elapsedUs-index*20000L>=guardMs*1000L;
    }
    private boolean gotRtp,decoded,voiced;
    private void observe(FixedDial.Reception observed){
        if(!gotRtp&&observed.firstPacketMs()!=null){gotRtp=true;signal("FIRST_RTP",observed.firstPacketMs()+" ms");}
        if(!decoded&&observed.firstDecodedMs()!=null){decoded=true;signal("FIRST_DECODE",observed.firstDecodedMs()+" ms");}
        if(!voiced&&observed.firstVoiceMs()!=null){voiced=true;signal("FIRST_VOICE",observed.firstVoiceMs()+" ms");}
    }

    private String late(TimingStop.Stage stage,long decisionUs){
        failure=Objects.requireNonNull(TimingStop.check(stage,sent,sentUs.length,decisionUs,
                route.line().guardMs(),cadence.clock()));
        long lag=failure.lagUs();
        notice=switch(stage){
            case BYE -> "主叫帧已送完，请求挂断落后 "+lag+" 微秒";
            case PLANNED_BYE -> "主叫帧已送完，计划挂断落后 "+lag+" 微秒";
            case AFTER_WRITE -> "送帧完成时已越限，落后 "+lag+" 微秒，停止后续主叫";
            default -> "送帧落后 "+lag+" 微秒，已停止，未补发";
        };
        signal("LATE",notice);
        return "LATE";
    }

    private void prepare(FixedDial channel,int index){
        long start=System.nanoTime();
        channel.prepare(index);
        cadence.prepared(index,System.nanoTime()-start);
    }

    private String play(FixedDial channel)throws IOException{
        try(var clock=Clock.forFixedFrames()){
            prepare(channel,0);
            origin=clock.startFixed();originMs=System.currentTimeMillis();
            channel.beginReception(origin);
            signal("MEDIA","协商完成并已 ACK");
            try{return dispatch(channel,clock);}
            finally{
                // 即使拆线写入失败，也保留此前触发的保护和实发前缀。
                try{channel.requestBye();}
                catch(IOException ex){byeFailed=true;signal("BYE_IO_ERROR","未能写出挂断请求");}
            }
        }
    }

    private String dispatch(FixedDial channel,Clock clock)throws IOException{
        var segments=flow.version().manifest().segments();
        int segment=0,guard=route.line().guardMs();
        long previous=0;
        while(sent<=sentUs.length){
            boolean last=sent==sentUs.length;
            long due=FrameCadence.due(sent,previous),limit=FrameCadence.limit(sent,guard);
            // 收音线程独立排空 UDP。发送侧只读一次不可变快照，不等待任何包。
            clock.fixedAt(due);
            long wake=System.nanoTime()-origin;
            cadence.receive(sent,System.nanoTime()-origin);
            var observed=channel.status();
            cadence.observe(sent,System.nanoTime()-origin);
            cadence.timer(sent,clock);
            long ready=System.nanoTime()-origin;
            long dispatch=System.nanoTime()-origin;
            cadence.boundary(sent,wake,ready,dispatch);
            if(channel.remoteEnded())return "REMOTE_ENDED";
            if(stop())return "STOPPED";
            if(dispatch>=limit)return late(last?PLANNED_BYE:DISPATCH,dispatch/1000);
            if(last)return "COMPLETED";
            long cpu=cadence.threadCpu();
            if(!channel.send(sent,origin+limit)){
                long at=channel.beforeWrite()-origin;
                cadence.attempt(sent,at);
                return late(BEFORE_WRITE,at/1000);
            }
            // 保留旧版统计点。写出成功并留存证据后才计 sentUs，保护与分位数均取这个更晚的时点。
            previous=System.nanoTime()-origin;
            sentUs[sent]=previous/1000;
            cadence.writeCpu(sent,cpu);
            cadence.attempt(sent,channel.beforeWrite()-origin);
            cadence.recordWrite(sent,channel.handedOff()-origin);
            cadence.retained(sent,channel.pcmAt()-origin,channel.wireAt()-origin);
            sent++;
            if(overLimit(sentUs[sent-1],sent-1,guard)){
                return late(AFTER_WRITE,sentUs[sent-1]);
            }
            // 把事件组装留到写后。收音线程不参与下一帧调度，末段收音在拆线后补记。
            if(sent<sentUs.length)prepare(channel,sent);
            observe(observed);
            while(segment<segments.size()&&segments.get(segment).from()<sent){
                var item=segments.get(segment++);
                if(item.type().equals("PLAY"))signal("PLAY",String.valueOf(item.index()));
            }
            if(sent%5==1||sent==sentUs.length)snapshot(channel.status());
        }
        throw new IllegalStateException("媒体边界异常");
    }
}
