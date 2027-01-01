package cn.voicelab.phone;

import java.io.IOException;
import java.nio.channels.DatagramChannel;
import java.nio.channels.SelectionKey;
import java.nio.channels.Selector;
import java.util.concurrent.CountDownLatch;

/** 独占接收端，共用已绑定的 UDP 端口。仅发布不可变计数快照，不获取媒体发送锁。 */
final class FixedReceiver implements AutoCloseable {
    private final FixedMedia media;
    private final Selector selector;
    private final Thread reader;
    private final CountDownLatch start=new CountDownLatch(1);
    private long origin;
    private volatile boolean finished,failed;
    private volatile FixedDial.Reception latest;

    FixedReceiver(FixedMedia media,DatagramChannel channel)throws IOException{
        this.media=media;
        latest=media.status();
        selector=Selector.open();
        try{
            channel.register(selector,SelectionKey.OP_READ);
            reader=Thread.ofPlatform().daemon().name("probe-rtp-receive").start(this::run);
        }catch(IOException|RuntimeException|Error ex){
            selector.close();
            throw ex;
        }
    }
    void begin(long origin){
        this.origin=origin;
        start.countDown();
    }
    FixedDial.Reception snapshot(){return latest;}
    boolean failed(){return failed;}
    void finish(){finished=true;}

    private void run(){
        try{
            start.await();
            while(!finished){
                if(selector.select()==0)continue;
                selector.selectedKeys().clear();
                if(finished)break;
                media.receive(origin);
                latest=media.status();
            }
        }catch(InterruptedException interrupted){
            Thread.currentThread().interrupt();
            failed=true;
        }catch(IOException|RuntimeException unavailable){
            failed=true;
        }
    }

    @Override public void close(){
        finished=true;
        start.countDown();
        selector.wakeup();
        boolean interrupted=false;
        while(reader.isAlive()){
            try{reader.join();}
            catch(InterruptedException ignored){interrupted=true;}
        }
        try{selector.close();}catch(IOException ignored){failed=true;}
        if(interrupted)Thread.currentThread().interrupt();
    }
}
