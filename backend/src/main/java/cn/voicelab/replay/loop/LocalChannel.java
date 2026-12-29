package cn.voicelab.replay.loop;

import cn.voicelab.common.Json;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.*;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Base64;
import static cn.voicelab.common.Problem.require;

/** 只服务本次合成会话的回环端点。无上游、无转发，不接受配置任意应答文本。 */
final class LocalChannel implements AutoCloseable {
    private final Socket socket;
    private final BufferedInputStream input;
    private final OutputStream output;
    private final boolean fish;
    LocalChannel(Socket socket,boolean fish)throws IOException{
        this.socket=socket;this.fish=fish;
        socket.setTcpNoDelay(true);socket.setSoTimeout(4500);
        input=new BufferedInputStream(socket.getInputStream());
        output=new BufferedOutputStream(socket.getOutputStream());
    }
    private int next()throws IOException{
        int b=input.read();
        if(b<0)throw new EOFException();
        return b;
    }
    private String line(int bound)throws IOException{
        var bytes=new ByteArrayOutputStream();
        while(bytes.size()<bound){
            int b=next();
            if(b=='\n')return bytes.toString(StandardCharsets.UTF_8).strip();
            bytes.write(b);
        }
        throw new IOException("合成回环消息超限");
    }
    private void headers(String text)throws IOException{
        output.write(text.getBytes(StandardCharsets.US_ASCII));output.flush();
    }
    boolean open()throws Exception{
        if(!fish)return true;
        String request=line(1024),key="";
        boolean done=false;
        for(int i=0;i<64;i++){
            String header=line(4096);
            if(header.isEmpty()){done=true;break;}
            if(header.regionMatches(true,0,"Sec-WebSocket-Key:",0,18))key=header.substring(18).strip();
        }
        require(done,"回环请求头过长");
        if(request.startsWith("GET /health ")){
            String body="{\"ok\":true,\"service\":\"fish-realtime-mac\",\"evaluation_policies\":[\"native\"]}";
            headers("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: "+
                    body.length()+"\r\n\r\n"+body);
            return false;
        }
        require(request.equals("GET /v1/realtime HTTP/1.1")&&key.length()==24,"回环连接类型不符");
        // 标准 WebSocket 升级应答，密钥只在该次握手中使用。
        String accept=Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest(
                (key+"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").getBytes(StandardCharsets.US_ASCII)));
        headers("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "+accept+"\r\n\r\n");
        return true;
    }
    JsonNode receive()throws IOException{
        if(!fish)return Json.parse(line(8192));
        int head=next(),flags=next(),n=flags&127;
        if((head&15)==8)throw new EOFException();
        require(head==129&&(flags&128)!=0&&n!=127,"只接收本机适配器完整的上行文本帧");
        if(n==126)n=(next()<<8)|next();
        require(n<=8192,"回环上行过长");
        var mask=input.readNBytes(4);var bytes=input.readNBytes(n);
        if(bytes.length!=n||mask.length!=4)throw new EOFException();
        for(int j=0;j<n;j++)bytes[j]^=mask[j%4];
        return Json.parse(new String(bytes,StandardCharsets.UTF_8));
    }
    private void frame(int type,byte[] data,int from,int length)throws IOException{
        require(length<=65535,"消息超过回环帧长度");
        output.write(type);
        if(length<126)output.write(length);
        else{output.write(126);output.write(length>>>8);output.write(length);}
        output.write(data,from,length);
    }
    void send(byte[] body,boolean fragment)throws IOException{
        if(!fish){output.write(body);output.write('\n');}
        else if(fragment){
            int p=Math.min(31,body.length-1);frame(1,body,0,p);frame(128,body,p,body.length-p);
        }else frame(129,body,0,body.length);
        output.flush();
    }
    void acknowledge()throws IOException{
        if(fish){frame(136,new byte[]{3,(byte)232},0,2);output.flush();}
    }
    public void close()throws IOException{socket.close();}
}
