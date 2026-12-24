package cn.voicelab.labeling;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.*;
import java.io.*;
import java.net.*;
import java.nio.channels.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.labeling.LabelPrediction.*;

@Component
final class LabelEngine {
    interface Sink {
        void begin(Meta meta);
        void receive(Part part);
    }
    private final String socket;
    LabelEngine(@Value("${VOICE_LABEL_SOCKET:}") String socket){this.socket=socket;}
    boolean available(){return !socket.isBlank() && Files.exists(Path.of(socket),LinkOption.NOFOLLOW_LINKS);}

    void predict(String mode,String lang,short[] main,short[] other,int skip,Sink sink,BooleanSupplier stopped){
        if(mode.equals("basic")){
            basic(main,other,skip,sink);
            return;
        }
        require(available(),"本机语音引擎未连接，可保留录音并改用基础分段或手工标注");
        try(var ch=SocketChannel.open(StandardProtocolFamily.UNIX)){
            var last=new java.util.concurrent.atomic.AtomicLong(System.nanoTime());
            Thread guard=Thread.startVirtualThread(()->{
                try{
                    while(ch.isOpen()){
                        Thread.sleep(750);
                        if(stopped.getAsBoolean() || System.nanoTime()-last.get()>TimeUnit.MINUTES.toNanos(4)){
                            ch.close();return;
                        }
                    }
                }catch(InterruptedException ignored){
                }catch(Exception e){try{ch.close();}catch(IOException ignored){}}
            });
            try{
                ch.connect(UnixDomainSocketAddress.of(socket));
                var out=new DataOutputStream(new BufferedOutputStream(Channels.newOutputStream(ch)));
                byte[] head=Json.write(Map.of("lang",lang,"skip",skip)).getBytes(java.nio.charset.StandardCharsets.UTF_8);
                out.writeInt(head.length);out.writeInt(main.length*2);out.writeInt(other.length*2);
                out.write(head);out.write(Audio.raw(main));out.write(Audio.raw(other));out.flush();
                var data=new DataInputStream(new BufferedInputStream(Channels.newInputStream(ch)));
                var m=read(data,Meta.class);
                sink.begin(m);last.set(System.nanoTime());
                for(int i=skip;i<m.total();i++){
                    sink.receive(read(data, Part.class));last.set(System.nanoTime());
                }
            }finally{guard.interrupt();}
        }catch(IOException e){
            throw new Problem("离线引擎中断或超时，请核对语音环境后继续。已完成的片段保留");
        }
    }
    private static <T> T read(DataInputStream in,Class<T> type)throws IOException{
        int len=in.readInt();
        require(len>0 && len<=512*1024,"离线引擎响应大小异常");
        byte[] raw=new byte[len];in.readFully(raw);
        return Json.read(new String(raw,java.nio.charset.StandardCharsets.UTF_8),type);
    }
    // 无模型时显式选择的基础方式，只能按能量标出声音区间，不推断说话人或转写。
    static List<List<Integer>> energy(short[] x){
        List<List<Integer>> spans=new ArrayList<>();
        int start=-1,last=-1;
        for(int at=0;at<x.length;at+=Audio.SAMPLES){
            int ms=at/16;
            if(Audio.level(Audio.frame(x,at))>=140){
                if(start<0)start=ms;
                last=Math.min(x.length/16,ms+20);
            }
            if(start>=0&&(ms-last>=180 || last-start>=22000 || at+Audio.SAMPLES>=x.length)){
                if(last-start>=80)spans.add(List.of(start,last));
                start=-1;
            }
        }
        return spans;
    }
    static void basic(short[] main,short[] other,int skip,Sink sink){
        var list=energy(main);var peer=energy(other);
        sink.begin(new Meta(list.size(),Json.digest(List.of("energy-v1",list,peer)),peer,"基础分段 · 声音能量",180,180));
        for(int i=skip;i<list.size();i++){
            int end=list.get(i).get(1);
            List<Pause> gaps=i+1<list.size() && list.get(i+1).get(0)>end ?
                    List.of(new Pause(end,list.get(i+1).get(0),null)):List.of();
            sink.receive(new Part(list.get(i).get(0),end,"",List.of(),"none",null,gaps));
        }
    }
}
