package cn.voicelab.phone;

import cn.voicelab.common.Problem;
import cn.voicelab.systems.probe.OutboundRoute;
import java.io.IOException;
import java.net.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.*;
import static cn.voicelab.common.Problem.require;

/** 有界的单路直拨对话。所有发送都限定到已登记下一跳。*/
public final class FixedDial implements AutoCloseable {
    public record Reception(int packets,int decoded,int invalid,int untrusted,int early,int unplaced,
                            int gaps,int recovered,int missing,int duplicate,Integer firstPacketMs,
                            Integer firstDecodedMs,Integer firstVoiceMs,Integer firstBothMs) {}
    public record Capture(Reception rx,short[] caller,short[] remote,long[] arrivalUs,String payloadHash,
                          int ssrc,int sequence,int timestamp,Integer firstIncomingSequence) {}
    public interface Observer {
        void signal(String type,String detail);
        boolean stop();
        void beforeInvite();
    }
    private final OutboundRoute route;
    private final Observer observer;
    private final InetSocketAddress peer;
    private final String id=Sip.nonce(),branch=Sip.nonce(),tag=Sip.nonce();
    private final Sip sip;
    private final FixedMedia media;
    private String uri,to,ack;
    private boolean established,closed;
    private volatile boolean confirmed;
    private volatile boolean lost,monitoring;
    private final AtomicBoolean remoteBye=new AtomicBoolean();
    private Thread monitor;
    private long byeSent;
    private FixedReceiver receiver;
    private String bye;
    private boolean byeAttempted;
    public FixedDial(OutboundRoute route,short[] input,Observer observer)throws IOException{
        this.route=route;this.observer=observer;
        var t=route.target();
        peer=new InetSocketAddress(t.ip(),t.port());uri=t.uri();to="<"+uri+">";
        sip=new Sip(route.line().bind(),0);
        try{media=new FixedMedia(route.line().bind(),route.line().rtpPort(),route.payload(),input);}
        catch(IOException|RuntimeException ex){sip.close();throw ex;}
    }
    private String contact(){return "sip:"+route.line().caller()+"@"+route.line().advertise()+":"+sip.port();}
    private String request(String method,int seq,String body){
        String b=method.equals("INVITE")||method.equals("CANCEL")||method.equals("ACK")&&!established?branch:Sip.nonce();
        return method+" "+uri+" SIP/2.0\r\nVia: SIP/2.0/UDP "+route.line().advertise()+":"+sip.port()+";branch=z9hG4bK"+b+
                ";rport\r\nFrom: <"+contact()+">;tag="+tag+"\r\nTo: "+to+"\r\nCall-ID: "+id+
                "\r\nCSeq: "+seq+" "+method+"\r\nMax-Forwards: 8\r\nContact: <"+contact()+">\r\n"+Sip.content(body);
    }
    private boolean matches(Sip.Message m){return m!=null&&peer.equals(m.sender())&&id.equals(m.id());}
    private static int status(Sip.Message m){
        return m.first().matches("SIP/2\\.0 [1-6][0-9]{2}( .*)?")?Integer.parseInt(m.first().substring(8,11)):0;
    }
    public String dial()throws IOException{
        String invite=request("INVITE",1,Sip.sdp(route.line().advertise(),media.port(),route.payload()));
        if(observer.stop())return "CANCELLED";
        observer.beforeInvite();
        if(observer.stop())return "CANCELLED";
        sip.send(peer,invite);
        observer.signal("INVITE",id);
        long start=System.nanoTime(),deadline=start+route.line().timeoutMs()*1_000_000L,next=start+500_000_000L;
        boolean provisional=false,cancelled=false,stopping=false,timedOut=false;
        int interval=500;
        while(true){
            long now=System.nanoTime();
            if(!stopping&&(observer.stop()||now>=deadline)){
                timedOut=now>=deadline;
                stopping=true;
                observer.signal("CANCEL_PENDING",timedOut?"等待应答超时":"请求停止");
                deadline=now+1_500_000_000L;
            }
            if(stopping&&now>=deadline)return timedOut?"TIMEOUT":"CANCELLED";
            if(stopping&&provisional&&!cancelled){
                sip.send(peer,request("CANCEL",1,""));cancelled=true;
                observer.signal("CANCEL","已收到临时响应");
            }else if(!stopping&&!provisional&&now>=next){
                sip.send(peer,invite);observer.signal("RETRANSMIT","同一 INVITE");
                interval=Math.min(interval*2,4000);next=now+interval*1_000_000L;
            }
            media.drainEarly();
            var m=sip.receive(20);
            if(!matches(m))continue;
            if(m.get("cseq").equals("1 CANCEL")&&m.status(200)){observer.signal("CANCEL_OK","200");continue;}
            if(!m.get("cseq").equals("1 INVITE")||!m.get("via").contains("branch=z9hG4bK"+branch))continue;
            int code=status(m);
            if(code==0)continue;
            if(code<200){
                observer.signal(code==180?"RINGING":"PROVISIONAL",String.valueOf(code));provisional=true;continue;
            }
            to=m.get("to");
            if(code>=300){
                sip.send(peer,request("ACK",1,""));observer.signal("REJECTED",String.valueOf(code));
                if(stopping||observer.stop())return timedOut?"TIMEOUT":"CANCELLED";
                return switch(code){
                    case 486,600->"BUSY";case 408,480->"TIMEOUT";case 401,407->"AUTH_REQUIRED";default->"REJECTED";
                };
            }
            // 收到最终应答前积压的早期媒体不计在接通后。
            media.drainEarly();
            established=true;
            observer.signal("ANSWER",String.valueOf(code));
            // Contact 只能改变登记端点内的对话用户，不接受重定向或额外路由。
            String contact=m.get("contact");
            int left=contact.indexOf('<'),right=contact.indexOf('>');
            if(left>=0&&right>left)contact=contact.substring(left+1,right);
            if(contact.matches("sip:[a-zA-Z0-9*+_.-]{1,64}@[0-9.]+:[0-9]{1,5}(;transport=udp)?")
                    &&contact.split("@")[1].split(";")[0].equals(route.target().ip()+":"+route.target().port()))uri=contact;
            ack=request("ACK",1,"");sip.send(peer,ack);observer.signal("ACK","成功应答已确认");
            if(stopping||observer.stop())return timedOut?"TIMEOUT":"CANCELLED";
            try{
                var params=Sip.media(m.body(),route.target().mediaIp());
                require(params.payload()==route.payload(),"应答编码与锁定编码不符");
                for(String line:m.body().split("\\r?\\n"))if(line.startsWith("a=rtpmap:"+params.payload()+" "))
                    require(line.strip().equalsIgnoreCase("a=rtpmap:"+params.payload()+" "+route.target().codec()+"/8000"),"编码映射不匹配");
                media.connect(params);
                observer.signal("NEGOTIATED",params.address()+":"+params.port()+" "+route.target().codec());
            }catch(Problem ex){observer.signal("SDP_ERROR",ex.getMessage());return "NEGOTIATION_FAILED";}
            // 在进入媒体时钟前完成随机分支和 SIP 文本组装。这里不发送 BYE。
            bye=request("BYE",2,"");
            receiver=media.receiver();
            monitoring=true;
            monitor=Thread.ofPlatform().daemon().name("probe-dialog").start(this::listen);
            return "CONNECTED";
        }
    }
    private void listen(){
        try{
            while(monitoring)dialog(sip.receive(15));
        }catch(IOException e){lost=true;}
    }
    private void dialog(Sip.Message m)throws IOException{
        if(!matches(m))return;
        if(m.method("BYE")&&m.get("cseq").endsWith(" BYE")){
            boolean first=remoteBye.compareAndSet(false,true);
            if(first)observer.signal("REMOTE_BYE","对端请求拆线");
            sip.send(peer,m.response("200 OK",tag,contact(),""));confirmed=true;
            if(first)observer.signal("BYE_OK","本机确认");
        }else if(status(m)/100==2&&m.get("cseq").equals("1 INVITE")&&ack!=null){
            sip.send(peer,ack);observer.signal("RE_ACK","重复应答");
        }else if(m.status(200)&&m.get("cseq").equals("2 BYE")){
            confirmed=true;observer.signal("BYE_OK","对端确认");
        }
    }
    public boolean remoteEnded(){return remoteBye.get();}
    public boolean released(){return confirmed;}
    public void prepare(int frame){media.prepare(frame);}
    public boolean send(int frame,long latestNanos)throws IOException{
        if(lost||receiver.failed())throw new IOException("电话连接中断");
        return media.send(frame,latestNanos);
    }
    public long byeSent(){return byeSent;}
    public ReceiveTrace trace(){return media.trace();}
    public long beforeWrite(){return media.beforeWrite();}
    public long pcmAt(){return media.pcmAt();}
    public long wireAt(){return media.wireAt();}
    public long handedOff(){return media.handedOff();}
    public void beginReception(long origin){receiver.begin(origin);}
    public Reception status(){return receiver.snapshot();}
    public boolean receiveFailed(){return receiver!=null&&receiver.failed();}

    // 发满或保护停止时直接发起拆线，等待应答与释放线程均移到发送时钟之外。
    public void requestBye()throws IOException{
        if(byeAttempted)return;
        byeAttempted=true;
        media.endReception();
        if(receiver!=null)receiver.finish();
        monitoring=false;
        if(!established||remoteEnded())return;
        if(bye==null)bye=request("BYE",2,"");
        observer.signal("BYE","本机请求拆线");
        sip.send(peer,bye);
        byeSent=System.nanoTime();
    }
    public Capture capture(){return media.capture();}
    @Override public void close(){
        if(closed)return;
        closed=true;
        try{
            requestBye();
            if(byeSent!=0){
                if(monitor!=null)monitor.join(100);
                for(int i=0;i<3&&!confirmed;i++){
                    if(i>0)sip.send(peer,bye);
                    long end=System.nanoTime()+250_000_000L;
                    while(!confirmed&&System.nanoTime()<end)dialog(sip.receive(25));
                }
            }else if(monitor!=null)monitor.join(100);
            // 保留短暂的收尾窗口，处理取消与成功应答交错时的重复 2xx 及交叉 BYE。
            if(established&&confirmed){
                long deadline=System.nanoTime()+120_000_000L;
                while(System.nanoTime()<deadline)dialog(sip.receive(20));
            }
        }catch(InterruptedException ex){Thread.currentThread().interrupt();}
        catch(IOException ignored){/* 单独记录释放证据 */}
        finally{
            if(established&&!confirmed)observer.signal("RELEASE_UNKNOWN","未取得拆线确认");
            if(receiver!=null)receiver.close();
            media.close();sip.close();
        }
    }
}
