package cn.voicelab.phone;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Problem;
import cn.voicelab.control.*;
import java.io.IOException;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;

final class Receiver implements AutoCloseable {
    private final String peer,contact,advertise,extension,tag=Sip.nonce();
    private final Timeline log;
    private final TraceLog destination;
    private final PhoneObservation watch=new PhoneObservation("callee");
    private final Sip sip;
    private final Rtp rtp;
    private final BooleanSupplier stopped;
    private final Session engine;
    private final String callKey;
    private Sip.Message offer;
    private String ok;
    private int lag;
    final Audio.Track caller=new Audio.Track(),assistant=new Audio.Track();

    Receiver(PhoneConfig cfg,boolean local,Session engine,Timeline log,BooleanSupplier stopped,
             String callKey,TraceLog destination) throws IOException {
        this.destination=destination;
        String bind=local?"127.0.0.1":cfg.bind();
        peer=local?"127.0.0.1":cfg.peer();
        advertise=local?"127.0.0.1":cfg.advertise();
        extension=cfg.extension();
        this.engine=engine;this.log=log;this.stopped=stopped;this.callKey=callKey;
        contact="sip:"+extension+"@"+advertise+":"+cfg.port();
        sip=new Sip(bind,cfg.port());
        try{rtp=new Rtp(bind,cfg.rtpStart(),watch);}catch(IOException e){sip.close();throw e;}
    }

    private void reply(Sip.Message m,String status) throws IOException {
        sip.send(m.sender(),m.response(status,tag,contact,""));
    }
    private Sip.Message receive(int timeout)throws IOException {
        var m=sip.receive(timeout);
        if(m==null || !m.sender().getAddress().getHostAddress().equals(peer))return null;
        if(m.method("OPTIONS")){reply(m,"200 OK");return null;}
        if(offer!=null && (!m.sender().equals(offer.sender()) || !m.id().equals(offer.id()))){
            if(m.method("INVITE"))reply(m,"486 Busy Here");
            return null;
        }
        return m;
    }
    private void answer()throws IOException {
        long until=System.nanoTime()+60_000_000_000L, retry=0;
        log.add("sip.wait","等待分机 "+extension+" 来电，最长 60 秒");
        while(!stopped.getAsBoolean() && System.nanoTime()<until){
            if(offer!=null && System.nanoTime()>=retry){
                sip.send(offer.sender(),ok);
                retry=System.nanoTime()+500_000_000L;
            }
            var m=receive(80);
            if(m==null)continue;
            if(offer==null && m.method("INVITE")){
                if(!m.first().startsWith("INVITE sip:"+extension+"@") || (!callKey.isEmpty() && !callKey.equals(m.id()))){
                    reply(m,"404 Not Found");continue;
                }
                Sip.Media media;
                try{media=Sip.media(m.body(),peer);}catch(Problem ex){reply(m,"488 Not Acceptable Here");continue;}
                if(!m.get("cseq").matches("[0-9]{1,9} INVITE") || m.id().isBlank()){
                    reply(m,"400 Bad Request");continue;
                }
                offer=m;
                watch.invite();
                reply(m,"100 Trying");
                rtp.connect(media);
                ok=m.response("200 OK",tag,contact,Sip.sdp(advertise,rtp.port(),media.payload()));
                until=System.nanoTime()+6_000_000_000L;
                log.add("sip.answer","来电已接听，等待 ACK");
                continue;
            }
            if(offer!=null && m.method("ACK") && m.get("cseq").equals(offer.get("cseq").replace("INVITE","ACK"))){
                watch.connected();
                log.add("sip.connected","收到 ACK，开始双向传输");
                return;
            }
            if(m.method("CANCEL")){
                reply(m,offer==null?"481 No Transaction":"200 OK");
                if(offer!=null)throw new Problem("呼叫方取消");
            }else if(m.method("BYE")){
                watch.bye();
                reply(m,"200 OK");
                watch.byeAck();
                throw new Problem("未完成接通即挂断");
            }
            else if(!m.method("ACK") && !m.method("INVITE"))reply(m,"405 Method Not Allowed");
        }
        if(stopped.getAsBoolean()) throw new CancellationException();
        throw new Problem(offer==null?"60 秒内没有符合条件的来电":"等待 ACK 超时");
    }

    void serve() {
        boolean connected=false, peerEnded=false;
        try {
            answer();
            connected=true;
            var clock=new Clock();
            int last=0,seen=0;
            for(int ms=0;ms<180000;ms+=Audio.FRAME_MS){
                clock.tick(ms);
                log.at(ms);
                watch.frame(ms);
                lag=clock.lag();
                if(stopped.getAsBoolean())throw new CancellationException();
                if(ms%100==0) {
                    var message=receive(1);
                    if(message!=null && message.method("BYE")){
                        watch.bye();
                        reply(message,"200 OK");
                        watch.byeAck();
                        log.add("sip.hangup","对端已挂断");peerEnded=true;break;
                    }
                    if(message!=null && message.method("INVITE")){
                        if(message.get("cseq").equals(offer.get("cseq"))) sip.send(message.sender(),ok);
                        else reply(message,"488 Not Acceptable Here");
                    }
                }
                short[] input=rtp.receive();
                if(rtp.received()!=seen){last=ms;seen=rtp.received();}
                if(ms-last>8000)throw new Problem("连续 8 秒未收到有效 RTP");
                caller.append(input);
                short[] frame=engine.tick(input);
                rtp.send(frame);
                assistant.append(frame);
                log.check();
            }
            if(rtp.received()==0)throw new Problem("已接通但未收到 RTP 数据包");
            if(!peerEnded)throw new Problem("已达到单通时长上限");
        }catch(IOException ex){throw new Problem("SIP 或 RTP 通道异常");}
        finally{
            if(connected && !peerEnded)hangup();
            log.add("rtp.summary",rtp.summary());
            destination.phone(watch.snapshot());
        }
    }
    int lag(){return lag;}
    private void hangup() {
        String target="sip:peer@"+peer+":"+offer.sender().getPort();
        String from=offer.get("to")+";tag="+tag;
        String request="BYE "+target+" SIP/2.0\r\nVia: SIP/2.0/UDP "+advertise+":"+sip.port()+
            ";branch=z9hG4bK"+Sip.nonce()+"\r\nFrom: "+from+"\r\nTo: "+offer.get("from")+
            "\r\nCall-ID: "+offer.id()+"\r\nCSeq: 1 BYE\r\nMax-Forwards: 8\r\n"+Sip.content("");
        try{sip.send(offer.sender(),request);watch.bye();}catch(IOException ignored){}
    }
    @Override public void close(){sip.close();rtp.close();}
}
