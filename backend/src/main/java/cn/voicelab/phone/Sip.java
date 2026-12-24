package cn.voicelab.phone;

import cn.voicelab.common.Problem;
import java.io.IOException;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import static cn.voicelab.common.Problem.require;

// 固定测试分机的 UDP 会话，路由由部署者给定，不接受录音或 SIP 头提供的第三方地址。
final class Sip implements AutoCloseable {
    record Media(String address,int port,int payload) {}
    record Message(InetSocketAddress sender,String first,Map<String,String> headers,String body) {
        String get(String name){return headers.getOrDefault(name.toLowerCase(Locale.ROOT),"");}
        boolean method(String method){return first.startsWith(method+" ");}
        boolean status(int status){return first.startsWith("SIP/2.0 "+status+" ");}
        String id(){return get("call-id");}
        String response(String status,String tag,String contact,String sdp) {
            String to=get("to");
            if(!to.contains(";tag="))to+=";tag="+tag;
            return "SIP/2.0 "+status+"\r\nVia: "+get("via")+"\r\nFrom: "+get("from")+"\r\nTo: "+to+
                    "\r\nCall-ID: "+id()+"\r\nCSeq: "+get("cseq")+"\r\nContact: <"+contact+">\r\n"+content(sdp);
        }
    }

    final DatagramSocket socket;
    Sip(String bind,int port) throws IOException {socket=new DatagramSocket(new InetSocketAddress(bind,port));}
    int port(){return socket.getLocalPort();}
    static String nonce(){return UUID.randomUUID().toString().replace("-","").substring(0,16);}
    static String content(String sdp){
        return (sdp.isBlank()?"":"Content-Type: application/sdp\r\n")+"Content-Length: "+sdp.getBytes(StandardCharsets.UTF_8).length+"\r\n\r\n"+sdp;
    }
    static String sdp(String ip,int port,int pt) {
        String id=Long.toString(System.currentTimeMillis());
        return "v=0\r\no=voice "+id+" "+id+" IN IP4 "+ip+"\r\ns=Voice Lab\r\nc=IN IP4 "+ip+
                "\r\nt=0 0\r\nm=audio "+port+" RTP/AVP "+pt+"\r\na=rtpmap:"+pt+" "+
                (pt==0?"PCMU":"PCMA")+"/8000\r\na=ptime:20\r\na=sendrecv\r\n";
    }

    static Media media(String sdp,String peer) {
        String address="";
        int pt=-1, port=-1;
        boolean audio=false;
        for(String line:sdp.split("\\r?\\n")){
            var parts=line.strip().split("\\s+");
            if(line.startsWith("c=")){
                require(parts.length==3 && parts[0].equals("c=IN") && parts[1].equals("IP4"),"仅支持 IPv4");
                address=parts[2];
            }
            if(line.startsWith("m=")){
                require(!audio && parts.length>=4 && parts[0].equals("m=audio") && parts[2].equals("RTP/AVP"),
                        "仅支持单路 RTP/AVP 音频");
                audio=true;
                require(parts[1].matches("[0-9]{1,5}"),"RTP 端口无效");
                port=Integer.parseInt(parts[1]);
                for(int i=3;i<parts.length;i++)if(parts[i].equals("0") || parts[i].equals("8")){
                    pt=Integer.parseInt(parts[i]);break;
                }
            }
            require(!line.startsWith("a=ptime:") || line.strip().equals("a=ptime:20"),"仅支持 20 ms RTP");
            require(!(line.startsWith("a=inactive") || line.startsWith("a=recvonly") || line.startsWith("a=sendonly")),"需要双向媒体");
        }
        require(address.equals(peer) && port>=1024 && port<=65535 && pt>=0,"媒体地址、端口或编码不在允许范围");
        return new Media(address,port,pt);
    }

    void send(InetSocketAddress peer,String message)throws IOException{
        byte[] b=message.getBytes(StandardCharsets.UTF_8);
        socket.send(new DatagramPacket(b,b.length,peer));
    }
    private final byte[] buffer=new byte[16384];
    Message receive(int timeout)throws IOException{
        socket.setSoTimeout(timeout);
        DatagramPacket p=new DatagramPacket(buffer,buffer.length);
        try {socket.receive(p);}catch(SocketTimeoutException ex){return null;}
        if(p.getLength()>=buffer.length)return null;
        String wire=new String(buffer,0,p.getLength(),StandardCharsets.UTF_8);
        int end=wire.indexOf("\r\n\r\n");
        if(end<0)return null;
        String[] lines=wire.substring(0,end).split("\r\n");
        Map<String,String> headers=new HashMap<>();
        for(int i=1;i<lines.length;i++){
            int pos=lines[i].indexOf(':');
            if(pos>0)headers.putIfAbsent(lines[i].substring(0,pos).strip().toLowerCase(Locale.ROOT),lines[i].substring(pos+1).strip());
        }
        if(!headers.keySet().containsAll(List.of("call-id","from","to","via","cseq"))) return null;
        return new Message((InetSocketAddress)p.getSocketAddress(),lines[0],headers,wire.substring(end+4));
    }
    @Override public void close(){socket.close();}
}
