package cn.voicelab.audio;

import java.io.IOException;
import java.net.StandardProtocolFamily;
import java.net.UnixDomainSocketAddress;
import java.nio.channels.ServerSocketChannel;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledOnOs;
import org.junit.jupiter.api.condition.OS;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(8)
@EnabledOnOs({OS.MAC,OS.LINUX})
class LocalSpeechTest {
    private Path dir,socket;
    private ServerSocketChannel server;
    private LocalSpeech speech;

    @BeforeEach void open()throws IOException{
        // macOS 的默认临时目录较长，Unix 套接字使用独立短路径。
        dir=Files.createTempDirectory(Path.of("/tmp"),"voice-");
        socket=dir.resolve("test");
        server=ServerSocketChannel.open(StandardProtocolFamily.UNIX);
        server.bind(UnixDomainSocketAddress.of(socket));
        speech=new LocalSpeech(socket.toString());
    }
    @AfterEach void close()throws IOException{
        if(server!=null)server.close();
        if(socket!=null)Files.deleteIfExists(socket);
        if(dir!=null)Files.deleteIfExists(dir);
    }

    @Test void replyWaitsForInFlightCheckWithoutInterruptingIt(){
        Thread owner=Thread.currentThread();
        var entered=new CountDownLatch(1);
        var completed=new AtomicBoolean();
        var interrupted=new AtomicBoolean();
        String answer=speech.exchange(Map.of(),new short[16],new short[0],()->{
            if(Thread.currentThread()==owner)return false;
            entered.countDown();
            try{Thread.sleep(180);completed.set(true);}
            catch(InterruptedException e){interrupted.set(true);}
            return false;
        },frames->{
            try{assertTrue(entered.await(3,TimeUnit.SECONDS));}
            catch(InterruptedException e){throw new IOException(e);}
            return "ok";
        });
        assertEquals("ok",answer);
        assertTrue(completed.get());
        assertFalse(interrupted.get());
    }

    @Test void cancellationStillUnblocksAnEngineRead(){
        var stopped=new AtomicBoolean();
        assertThrows(CancellationException.class,()->speech.exchange(
                Map.of(),new short[16],new short[0],stopped::get,frames->{
                    stopped.set(true);
                    return frames.next(String.class);
                }));
    }
}
