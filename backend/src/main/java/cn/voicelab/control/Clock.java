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
    private final DarwinFrameTimer darwin;
    private long started;
    private boolean running;
    private int maxLag;

    public Clock() throws IOException {this(false);}
    public static void prepareFixedFrames(){if(MAC)DarwinFrameTimer.prepare();}

    /** 专用于固定主叫帧表。既有来电、对练与固定录音继续使用原有等待方式。 */
    public static Clock forFixedFrames() throws IOException {return new Clock(true);}

    private Clock(boolean fixedFrames) throws IOException {
        this.fixedFrames=fixedFrames;
        darwin=fixedFrames&&MAC?new DarwinFrameTimer():null;
        // macOS 后台线程的 park 可能合并多个 20 ms 周期。只用选择器的超时机制，不注册网络通道。
        timer=MAC?Selector.open():null;
    }

    public long startFixed(){
        if(!fixedFrames||running)throw new IllegalStateException("固定帧表只能启动一次");
        if(darwin!=null)darwin.begin();
        running=true;
        started=System.nanoTime();
        return started;
    }

    public void tick(int ms)throws IOException{
        if(!running){started=System.nanoTime();running=true;}
        waitUntil(ms*1_000_000L);
    }

    /** origin 与发送侧共用。等待早醒时只重算剩余时间，不移动基准。 */
    public void fixedAt(long offsetNanos)throws IOException{
        if(!running||!fixedFrames)throw new IllegalStateException("固定媒体时钟尚未启动");
        waitUntil(offsetNanos);
    }

    public String strategy(){return darwin==null?"JAVA_PARK":darwin.strategy();}

    private void waitUntil(long offsetNanos)throws IOException{
        long deadline=started+offsetNanos;
        long left=deadline-System.nanoTime();
        while(left>0){
            if(fixedFrames)waitForFrame(left);
            else if(timer==null)LockSupport.parkNanos(left);
            else timer.select(Math.max(1,left/1_000_000L));
            if(Thread.interrupted())throw new CancellationException();
            left=deadline-System.nanoTime();
        }
        maxLag=Math.max(maxLag,(int)(-left/1_000_000L));
        if(!fixedFrames&&maxLag>2000)throw new Problem("媒体调度落后超过 2 秒");
    }

    // 固定帧的通用后备路径。限定单次等待跨度，最后一小段忙等，常规媒体不进入这一路径。
    private void waitForFrame(long left)throws IOException{
        if(darwin!=null&&darwin.active())darwin.pause(left);
        else if(timer!=null&&left>2_500_000L)timer.select(Math.min(4,(left-1_500_000L)/1_000_000L));
        else if(timer==null&&left>300_000L)LockSupport.parkNanos(left-200_000L);
        else Thread.onSpinWait();
    }

    public int lag(){return maxLag;}

    @Override public void close()throws IOException{
        try{if(darwin!=null)darwin.close();}
        finally{if(timer!=null)timer.close();}
    }
}
