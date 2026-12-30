package cn.voicelab.control;

import java.io.IOException;
import java.nio.channels.Selector;
import java.util.concurrent.locks.LockSupport;
import java.util.concurrent.CancellationException;
import cn.voicelab.common.Problem;

/** 每通独立计时。从第一拍起按单调时钟等待，保持原媒体坐标和迟到统计。 */
public final class Clock implements MediaClock {
    private static final boolean MAC=System.getProperty("os.name","").startsWith("Mac");
    private final Selector timer;
    private final boolean fixedFrames;
    private long started;
    private boolean running;
    private int maxLag;

    public Clock() throws IOException {this(false);}

    /** 仅固定主叫帧表采用分段等待。既有来电、对练与固定录音继续使用原有等待方式。 */
    public static Clock forFixedFrames() throws IOException {return new Clock(true);}

    private Clock(boolean fixedFrames) throws IOException {
        this.fixedFrames=fixedFrames;
        // macOS 后台线程的 park 可能合并多个 20 ms 周期。只用选择器的超时机制，不注册网络通道。
        timer=MAC?Selector.open():null;
    }

    public void tick(int ms) throws IOException {
        if(!running){started=System.nanoTime();running=true;}
        long deadline=started+ms*1_000_000L;
        long left=deadline-System.nanoTime();
        while(left>0){
            if(timer==null)LockSupport.parkNanos(left);
            else if(fixedFrames)waitForFrame(left);
            else timer.select(Math.max(1,left/1_000_000L));
            if(Thread.interrupted())throw new CancellationException();
            left=deadline-System.nanoTime();
        }
        maxLag=Math.max(maxLag,(int)(-left/1_000_000L));
        if(!fixedFrames && maxLag>2000)throw new Problem("媒体调度落后超过 2 秒");
    }

    // macOS 长超时可能被合并。提前唤醒后重新核对单调时钟，最后最多 350 μs 短等。
    // 无论等待提前还是迟到，帧时点始终相对起点。执行器按冻结的线路上限决定是否中断。
    private void waitForFrame(long left) throws IOException {
        if(left>2_000_000L){
            long leadMs=left>=6_000_000L?4:1;
            timer.select(Math.max(1,left/1_000_000L-leadMs));
        }else if(left>350_000L)LockSupport.parkNanos(left-250_000L);
        else Thread.onSpinWait();
    }

    public int lag(){return maxLag;}

    @Override public void close()throws IOException{
        if(timer!=null)timer.close();
    }
}
