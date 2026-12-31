package cn.voicelab.control;

import cn.voicelab.common.Json;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.Set;

/** 仅加载构建时打入本包的时钟。未随包提供或本机不支持时使用 Java 路径。 */
final class DarwinFrameTimer implements AutoCloseable {
    private static final boolean AVAILABLE=load();
    private final Thread owner=Thread.currentThread();
    private int mode;
    private boolean fallback;

    static void prepare(){ /* 触发一次类初始化，避免在接通后才加载本地资源。 */ }

    private static boolean load(){
        String arch=System.getProperty("os.arch","");
        if(!Set.of("aarch64","x86_64").contains(arch)||Boolean.getBoolean("voice.probe.javaClock"))return false;
        String base="/frame-clock/voice-frame-"+arch+".dylib";
        try(var binary=DarwinFrameTimer.class.getResourceAsStream(base);
            var signature=DarwinFrameTimer.class.getResourceAsStream(base+".sha256")){
            if(binary==null||signature==null)return false;
            String digest=new String(signature.readNBytes(80),StandardCharsets.US_ASCII).trim();
            byte[] contents=binary.readNBytes(1_048_576);
            if(binary.read()!=-1||!digest.equals(Json.hash(contents)))return false;
            Path file=Files.createTempFile("voice-frame-", ".dylib");
            try{
                Files.write(file,contents);
                if(!digest.equals(Json.hash(Files.readAllBytes(file))))return false;
                System.load(file.toAbsolutePath().toString());
            }finally{Files.deleteIfExists(file);}
            return true;
        }catch(IOException|SecurityException|LinkageError unavailable){return false;}
    }

    void begin(){
        if(AVAILABLE&&!owner.isVirtual()){
            try{mode=open();}catch(LinkageError unavailable){fallback=true;}
        }
    }

    boolean active(){return mode!=0;}
    String strategy(){
        return switch(mode){
            case 2 -> "DARWIN_DEADLINE";
            case 1 -> "DARWIN_TIMER";
            default -> fallback?"JAVA_FALLBACK":"JAVA_KQUEUE";
        };
    }

    void pause(long left)throws IOException{
        requireOwner();
        if(left<=145_000L)Thread.onSpinWait();
        else if(!waitOnce(Math.min(20_000_000L,left-125_000L))){
            fallback=true;
            close();
        }
    }

    private void requireOwner(){
        if(Thread.currentThread()!=owner)throw new IllegalStateException("媒体时钟不可跨线程使用");
    }
    @Override public void close()throws IOException{
        if(!active())return;
        requireOwner();
        mode=0;
        if(!release())throw new IOException("固定媒体线程未能恢复普通调度");
    }
    private static native int open();
    private static native boolean waitOnce(long nanos);
    private static native boolean release();
}
