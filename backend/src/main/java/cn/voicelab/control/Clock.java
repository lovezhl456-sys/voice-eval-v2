package cn.voicelab.control;

import java.io.IOException;
import java.nio.channels.Selector;
import java.util.concurrent.locks.LockSupport;
import java.util.concurrent.CancellationException;
import cn.voicelab.common.Problem;

/** 每通独立计时。从第一拍起按单调时钟等待，保持原媒体坐标和迟到统计。 */
public final class Clock implements AutoCloseable {
    private static final boolean MAC=System.getProperty("os.name","").startsWith("Mac");
    private final Selector timer;
    private long started;
    private boolean running;
    private int maxLag;

    public Clock() throws IOException {
        // macOS 后台线程的 park 可能合并多个 20 ms 周期。只用选择器的超时机制，不注册网络通道。
        timer=MAC?Selector.open():null;
    }

    public void tick(int ms) throws IOException {
        if(!running){started=System.nanoTime();running=true;}
        long deadline=started+ms*1_000_000L;
        long left=deadline-System.nanoTime();
        while(left>0){
            if(timer==null)LockSupport.parkNanos(left);
            else timer.select(Math.max(1,left/1_000_000L));
            if(Thread.interrupted())throw new CancellationException();
            left=deadline-System.nanoTime();
        }
        maxLag=Math.max(maxLag,(int)(-left/1_000_000L));
        if(maxLag>2000)throw new Problem("媒体调度落后超过 2 秒");
    }

    public int lag(){return maxLag;}

    @Override public void close()throws IOException{
        if(timer!=null)timer.close();
    }
}
