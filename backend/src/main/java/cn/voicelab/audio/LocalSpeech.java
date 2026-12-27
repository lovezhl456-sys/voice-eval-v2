package cn.voicelab.audio;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import java.io.*;
import java.net.StandardProtocolFamily;
import java.net.UnixDomainSocketAddress;
import java.nio.channels.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.function.BooleanSupplier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

// 只允许启动器配置的本机处理器。不同业务各自声明允许发送的字段，不序列化整份用例或标注。
@Component
public final class LocalSpeech {
    private final String socket;
    public LocalSpeech(@Value("${VOICE_LABEL_SOCKET:}") String socket){this.socket=socket;}
    public boolean available(){
        return !socket.isBlank()&&Files.exists(Path.of(socket),LinkOption.NOFOLLOW_LINKS);
    }
    @FunctionalInterface public interface Reply<T> { T receive(Frames in)throws IOException; }
    public static final class Frames {
        private final DataInputStream data;
        private volatile long last=System.nanoTime();
        private Frames(SocketChannel channel){
            data=new DataInputStream(new BufferedInputStream(Channels.newInputStream(channel)));
        }
        public <T> T next(Class<T> type)throws IOException{
            int len=data.readInt();
            require(len>0&&len<=512*1024,"离线引擎响应大小异常");
            byte[] raw=new byte[len];data.readFully(raw);
            last=System.nanoTime();
            return Json.read(new String(raw,StandardCharsets.UTF_8),type);
        }
    }
    public <T> T exchange(Map<String,?> request,short[] main,short[] other,BooleanSupplier stopped,Reply<T> receiver){
        return exchange(request,main,other,stopped,receiver,main.length==0?30:240);
    }
    // 复核处理器还需等待已确认的工作流完成。单独声明空闲上限，不放宽其他业务的超时。
    public <T> T exchange(Map<String,?> request,short[] main,short[] other,BooleanSupplier stopped,Reply<T> receiver,int idleSeconds){
        require(idleSeconds>0&&idleSeconds<=240,"处理器等待时长不合理");
        require(available(),"本机语音引擎未连接，请核对离线环境");
        if(stopped.getAsBoolean())throw new CancellationException();
        try(var channel=SocketChannel.open(StandardProtocolFamily.UNIX)){
            var data=new Frames(channel);
            long timeout=TimeUnit.SECONDS.toNanos(idleSeconds);
            var finished=new CountDownLatch(1);
            Thread guard=Thread.startVirtualThread(()->{
                try{
                    while(channel.isOpen()&&!finished.await(500,TimeUnit.MILLISECONDS)){
                        if(stopped.getAsBoolean()||System.nanoTime()-data.last>timeout){
                            channel.close();
                            return;
                        }
                    }
                }catch(InterruptedException ignored){
                }catch(Exception ex){try{channel.close();}catch(IOException ignored){}}
            });
            try{
                channel.connect(UnixDomainSocketAddress.of(socket));
                var out=new DataOutputStream(new BufferedOutputStream(Channels.newOutputStream(channel)));
                byte[] head=Json.write(request).getBytes(StandardCharsets.UTF_8);
                out.writeInt(head.length);out.writeInt(main.length*2);out.writeInt(other.length*2);
                out.write(head);out.write(Audio.raw(main));out.write(Audio.raw(other));out.flush();
                return receiver.receive(data);
            }finally{
                // 停止检查可能正在使用持有媒体锁的数据库连接。中断虚拟线程会连带关闭连接。
                finished.countDown();
                boolean interrupted=false;
                while(guard.isAlive()){
                    try{guard.join();}catch(InterruptedException ex){interrupted=true;}
                }
                if(interrupted)Thread.currentThread().interrupt();
            }
        }catch(IOException e){
            if(stopped.getAsBoolean())throw new CancellationException();
            throw new Problem("本机引擎中断或超时，请核对服务状态和处理器版本。已完成的记录保留");
        }
    }
}
