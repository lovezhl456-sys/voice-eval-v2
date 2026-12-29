package cn.voicelab.control;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.common.Json;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;

// 独立于评分日志的有界旁路。只接收代码定义的阶段和动作，禁止写入转写、请求、地址或远端 ID。
// ms 是本侧媒体帧坐标，monoUs 从本通创建时起计。两者不可直接相减。输入/网关上报值另列。
public final class TraceLog {
    public record Point(int seq,Integer turn,Integer generation,Integer span,String stage,String event,
                        String source,String clock,Integer ms,Long monoUs,Long durationUs,Integer valueMs,String status) {}
    // 信令为本侧观测开始后的单调毫秒。媒体为各自的录音帧，两侧没有共用零点。
    public record SignalTimes(Integer inviteMs,Integer connectedMs,Integer byeMs,Integer byeAckMs) {}
    public record MediaTimes(Integer firstPacketMs,Integer firstDecodedMs,Integer firstVoiceMs,
                             Integer lastPacketMs,Integer byeMs) {}
    public record PacketCounts(int sent,int received,int decoded,int invalid,int gaps,int recovered,
                               int reordered,int late,int duplicates,int wraps,int unclassified,Integer afterBye) {}
    public record PhoneLeg(String side,String codec,SignalTimes signal,MediaTimes media,
                           PacketCounts packets,List<String> flags) {}
    public record Snapshot(int version,String observer,int dropped,int legacyDropped,List<Point> points,
                           @JsonInclude(JsonInclude.Include.NON_EMPTY) List<PhoneLeg> phone,
                           @JsonInclude(JsonInclude.Include.NON_NULL) JsonNode playout) {
        public Snapshot(int version,String observer,int dropped,int legacyDropped,List<Point> points){
            this(version,observer,dropped,legacyDropped,points,null,null);
        }
    }
    public static final class Generation {
        private final Integer turn;
        private final int number;
        private volatile boolean cancelled;
        private boolean voiceResolved;
        private Generation(Integer turn,int number){this.turn=turn;this.number=number;}
        public int number(){return number;}
        public boolean cancelled(){return cancelled;}
    }
    public record Request(Generation owner,int span,String stage,String source,long started) {}

    private static final int LIMIT=1024;
    private final long origin=System.nanoTime();
    private final List<Point> points=new ArrayList<>();
    private final ThreadLocal<Generation> worker=new ThreadLocal<>();
    private volatile int media=-1;
    private volatile Integer turn;
    private String observer;
    private PlayoutMeter playout;

    // 仅固定回放的直连适配器启用。电话、自然通话及旧报告沿用原观测范围。
    public PlayoutMeter playout(){return playout;}
    public void measurePlayout(PlayoutMeter.Transport transport){
        if("direct".equals(observer))playout=new PlayoutMeter(transport);
    }
    private int generation,span,dropped,legacyDropped;
    private boolean sealed,partial;
    private int assignedAt=-1;
    private PhoneLeg caller,callee;

    public void observe(String side){observer=side;}
    void media(int ms){media=ms;}
    synchronized void legacyDrop(){if(!sealed)legacyDropped++;}
    public synchronized void omitted(){if(!sealed)dropped++;}
    public synchronized void input(int n){
        turn=n;partial=false;
        media(null,"input","start","recorder");
    }
    // 流式识别只记首个非空片段和明确的定稿事件，不能从识别片段推断模型首词。
    public synchronized void recognition(boolean complete){
        if(!complete&&partial)return;
        partial=!complete;
        media(null,"asr",complete?"final":"partial","stream");
    }
    public synchronized Generation next(){return new Generation(turn,++generation);}
    public synchronized Generation unanchored(){return new Generation(null,++generation);}
    // 检测、预取与正式合成可能在不同线程，绑定必须在提交任务时捕获，不能在返回时猜所属轮次。
    public <T> T within(Generation owner,Callable<T> work) throws Exception{
        Generation previous=worker.get();
        worker.set(owner);
        try{return work.call();}
        finally{if(previous==null)worker.remove();else worker.set(previous);}
    }
    public synchronized Request start(String stage,String source){
        var request=new Request(worker.get(),++span,stage,source,System.nanoTime());
        boolean late=request.owner()!=null&&request.owner().cancelled;
        add(request.owner(),request.span(),stage,"start",source,"monotonic",media,request.started(),null,null,late?"late":"observed");
        return request;
    }
    public synchronized void finish(Request req,boolean ok){
        long end=System.nanoTime();
        boolean late=req.owner()!=null&&req.owner().cancelled;
        add(req.owner(),req.span(),req.stage(),"end",req.source(),"monotonic",media,end,
                (end-req.started())/1000,null,late?"late":ok?"observed":"failed");
    }
    public synchronized void cancel(Generation owner,String source){
        if(owner!=null){
            if(owner.cancelled)return;
            owner.cancelled=true;
        }
        int at=media;
        response(owner,"cancel",at);
        add(owner,null,"response","cancel",source,"media",at,System.nanoTime(),null,null,"cancelled");
    }
    private void response(Generation owner,String event,int at){
        if(playout!=null)playout.response(owner==null?0:owner.number,owner==null?null:owner.turn,event,at);
    }
    public synchronized void media(Generation owner,String stage,String event,String source){
        int at=media;
        if("response".equals(stage))response(owner,event,at);
        add(owner,null,stage,event,source,"media",at,System.nanoTime(),null,null,
                owner!=null&&owner.cancelled?"late":"observed");
    }
    public void late(Generation owner,String stage,String source){
        add(owner,null,stage,"late",source,"media",media,System.nanoTime(),null,null,"late");
    }
    public void reported(Generation owner,String stage,String event,String clock,Integer value){
        add(owner,null,stage,event,"gateway",clock,media,System.nanoTime(),null,value,"reported");
    }
    public void elapsed(String stage,String event,String source,long nanos){
        add(null,null,stage,event,source,"monotonic",media,System.nanoTime(),nanos/1000,null,"observed");
    }
    public void truncate(int end){
        add(null,null,"capture","truncated","recorder","media",end,System.nanoTime(),null,null,"truncated");
    }
    // 同一代回答的尾声可能覆盖下一段输入，已知其归属时不得再补记为新轮的无主首声。
    boolean needsVoice(Generation owner){
        if(observer==null||owner==null)return false;
        assignedAt=media;
        return !owner.voiceResolved;
    }
    void voiced(Generation owner){
        owner.voiceResolved=true;
        media(owner,"playback","first_voice","recorder");
    }
    // 混合有声帧不能拆出各代起声时间，后续纯净帧也只能给出上界，不作精确值入样。
    void ambiguous(List<Generation> owners){
        for(var owner:owners){
            if(owner!=null&&!owner.voiceResolved){
                owner.voiceResolved=true;
                omitted();
            }
        }
    }
    public void unassignedVoice(int at){
        // 电话收包及无法获知回答 ID 的端点只记本侧起声，不能由转写推断回答代次。
        if(observer==null||at==assignedAt||"inbound".equals(observer))return;
        add(null,null,"playback","first_voice","recorder","media",at,System.nanoTime(),null,null,"observed");
    }
    // 两端在各自收尾时提交一次不可变摘要，不逐包追加事件。
    public synchronized void phone(PhoneLeg leg){
        if(sealed)return;
        if("caller".equals(leg.side()))caller=leg;
        if("callee".equals(leg.side()))callee=leg;
    }
    public synchronized Snapshot snapshot(){
        if(observer==null)return null;
        sealed=true;
        List<PhoneLeg> phone=null;
        if(caller!=null)phone=callee==null?List.of(caller):List.of(caller,callee);
        else if(callee!=null)phone=List.of(callee);
        // 通后才编码。读取旧版或未知版本时原样保留，避免将缺失数字反序列化成 0。
        var state=playout==null?null:playout.snapshot();
        return new Snapshot(1,observer,dropped,legacyDropped,List.copyOf(points),phone,
                state==null?null:Json.MAPPER.valueToTree(state));
    }
    private synchronized void add(Generation g,Integer request,String stage,String event,String source,
                                  String clock,int at,long when,Long duration,Integer value,String state){
        if(observer==null||sealed)return;
        if(points.size()>=LIMIT){dropped++;return;}
        // 协议上缺少回答 ID 的迟到包可能属于旧轮，不能套用当前输入轮次。
        boolean anonymous=g==null&&(source.equals("gateway")||source.equals("stream")||source.equals("downlink"))
                &&(stage.equals("response")||stage.equals("llm")||stage.equals("playback"));
        boolean unknownVoice=g==null&&observer.equals("direct")&&stage.equals("playback")&&source.equals("recorder");
        Integer input=anonymous||unknownVoice?null:g==null?turn:g.turn;
        points.add(new Point(points.size()+1,input,g==null?null:g.number,request,stage,event,
                source,clock,at<0?null:at,(when-origin)/1000,duration,value,state));
    }
}
