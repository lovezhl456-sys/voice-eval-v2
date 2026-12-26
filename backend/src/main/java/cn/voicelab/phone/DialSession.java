package cn.voicelab.phone;

import cn.voicelab.control.*;
import cn.voicelab.common.Problem;
import java.net.*;
import java.io.IOException;
import java.util.function.BooleanSupplier;

final class DialSession implements Session {
    private final Timeline log;
    private final PhoneObservation watch;
    private final String ip, uri, id, branch=Sip.nonce(), tag=Sip.nonce();
    private final InetSocketAddress peer;
    private Sip sip;
    private Rtp rtp;
    private String to,requestUri,ack;
    private boolean connected,closed;

    DialSession(PhoneConfig cfg,boolean local,boolean pcma,Timeline log,BooleanSupplier stopped,String callKey) {
        id=local?callKey:Sip.nonce();
        this.log=log;
        watch=new PhoneObservation("caller",System::nanoTime,log::measureOutput);
        ip=local?"127.0.0.1":cfg.advertise();
        String bind=local?ip:cfg.bind();
        peer=local?new InetSocketAddress(ip,cfg.port()):new InetSocketAddress(cfg.peer(),Integer.parseInt(cfg.dial().split(":")[1]));
        uri="sip:"+(local?cfg.extension()+"@"+ip+":"+cfg.port():cfg.dial());
        requestUri=uri; to="<"+uri+">";
        try {
            sip=new Sip(bind,0);
            rtp=new Rtp(bind,cfg.rtpStart()+2,watch);
            String invite=request("INVITE",1,Sip.sdp(ip,rtp.port(),pcma?8:0));
            log.add("sip.invite","发送 INVITE");
            long until=System.nanoTime()+10_000_000_000L, resend=0;
            boolean provisional=false;
            while(System.nanoTime()<until && !stopped.getAsBoolean()){
                if(!provisional && System.nanoTime()>=resend){
                    sip.send(peer,invite);watch.invite();resend=System.nanoTime()+600_000_000L;
                }
                var m=sip.receive(120);
                if(!matches(m) || !m.get("cseq").equals("1 INVITE"))continue;
                if(m.first().startsWith("SIP/2.0 1")){provisional=true;continue;}
                to=m.get("to");
                if(!m.status(200)){
                    sip.send(peer,request("ACK",1,""));
                    throw new Problem("SIP 呼叫被拒绝，状态 "+m.first().split(" ")[1]);
                }
                String contact=m.get("contact");
                if(contact.startsWith("<sip:") && contact.contains(">"))requestUri=contact.substring(1,contact.indexOf('>'));
                connected=true;
                ack=request("ACK",1,"");
                sip.send(peer,ack);
                watch.connected();
                var media=Sip.media(m.body(),peer.getAddress().getHostAddress());
                Problem.require(media.payload()==(pcma?8:0),"对端选择了未提议的编码");
                rtp.connect(media);
                log.add("sip.ack","收到 200，发送 ACK");
                return;
            }
            sip.send(peer,request("CANCEL",1,""));
            throw new Problem("SIP 呼叫已取消或接听超时");
        }catch(Exception e){close();throw e instanceof Problem p?p:new Problem("SIP 呼叫失败，请检查测试分机和端口");}
    }

    private boolean matches(Sip.Message m){return m!=null && m.sender().equals(peer) && m.id().equals(id);}
    private String contact(){return "sip:lab@"+ip+":"+sip.port();}
    private String request(String method,int seq,String body) {
        String b=(method.equals("INVITE") || method.equals("CANCEL") || (method.equals("ACK") && !connected))?branch:Sip.nonce();
        return method+" "+requestUri+" SIP/2.0\r\nVia: SIP/2.0/UDP "+ip+":"+sip.port()+";branch=z9hG4bK"+b+
                ";rport\r\nFrom: <"+contact()+">;tag="+tag+"\r\nTo: "+to+"\r\nCall-ID: "+id+
                "\r\nCSeq: "+seq+" "+method+"\r\nMax-Forwards: 8\r\nContact: <"+contact()+">\r\n"+Sip.content(body);
    }
    @Override public short[] tick(short[] input) {
        try {
            watch.frame(log.now());
            if(log.now()%100==0) {
                var m=sip.receive(1);
                if(matches(m)) {
                    if(m.method("BYE")){
                        watch.bye();
                        sip.send(peer,m.response("200 OK",tag,contact(),""));connected=false;
                        watch.byeAck();
                        throw new Problem("测试分机提前挂断");
                    }
                    if(m.status(200) && m.get("cseq").equals("1 INVITE"))sip.send(peer,ack);
                }
            }
            rtp.send(input);
            return rtp.receive();
        } catch(IOException e){throw new Problem("电话媒体传输中断");}
    }
    @Override public boolean busy(){return false;}
    int received(){return rtp.received();}
    @Override public void close() {
        if(closed)return;
        closed=true;
        if(connected) {
            try{
                String bye=request("BYE",2,"");
                for(int n=0;n<3;n++){
                    sip.send(peer,bye);
                    watch.bye();
                    var m=sip.receive(160);
                    if(matches(m) && m.status(200) && m.get("cseq").equals("2 BYE")){
                        watch.byeAck();
                        log.add("sip.bye","挂断已确认");break;
                    }
                }
            }catch(IOException ignored){log.add("sip.close","未收到挂断确认");}
        }
        if(rtp!=null){
            if(rtp.sent>0 && rtp.received()==0)log.fail("已接通但对端未返回有效 RTP");
            log.add("rtp.received",rtp.summary());rtp.close();
        }
        if(sip!=null)sip.close();
        log.trace.phone(watch.snapshot());
    }
}
