package cn.voicelab.control;

import java.io.IOException;
import java.nio.channels.Selector;
import java.util.concurrent.locks.LockSupport;
import java.util.concurrent.CancellationException;
import cn.voicelab.common.Problem;

/** 每通独立计时。从第一拍起按单调时钟等待，保持原媒体坐标和迟到统计。 */
public final class Clock implements MediaClock {
    private static final boolean MAC=System.getProperty("os.name","").startsWith("Mac");
    private Selector timer;
    private final boolean fixedFrames;
    private final DarwinFrameTimer darwin;
    private long started;
    private boolean running;
    private int maxLag;
    private int selections;
    private Thread owner;
    private int oldPriority;
    private long selected,returned;

    public Clock() throws IOException {this(false);}
    public static void prepareFixedFrames(){if(MAC)DarwinFrameTimer.prepare();}

    /** 专用于固定主叫帧表。既有来电、对练与固定录音继续使用原有等待方式。 */
    public static Clock forFixedFrames() throws IOException {return new Clock(true);}

    private Clock(boolean fixedFrames) throws IOException {
        this.fixedFrames=fixedFrames;
        darwin=fixedFrames&&MAC?new DarwinFrameTimer():null;
        // macOS 后台线程的 park 可能合并多个 20 ms 周期。只用选择器的超时机制，不注册网络通道。
        timer=MAC&&!fixedFrames?Selector.open():null;
    }

    public long startFixed()throws IOException{
        if(!fixedFrames||running)throw new IllegalStateException("固定帧表只能启动一次");
        if(darwin!=null){
            darwin.begin();
            if(!darwin.active()){
                timer=Selector.open();
                // 仅调整当前 Java 平台线程的调度提示，不改变进程策略或其他线程。
                owner=Thread.currentThread();
                oldPriority=owner.getPriority();
                if(!owner.isVirtual())owner.setPriority(Thread.MAX_PRIORITY);
            }
        }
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
        selections=0;
        if(darwin!=null)darwin.reset();
        waitUntil(offsetNanos);
    }

    public String strategy(){
        if(fixedFrames&&MAC&&(darwin==null||!darwin.active()))return "JAVA_KQUEUE";
        return darwin==null?"JAVA_PARK":darwin.strategy();
    }

    private void waitUntil(long offsetNanos)throws IOException{
        long deadline=started+offsetNanos;
        long left=deadline-System.nanoTime();
        while(left>0){
            if(fixedFrames)waitForFrame(deadline,left);
            else if(timer==null)LockSupport.parkNanos(left);
            else timer.select(Math.max(1,left/1_000_000L));
            if(Thread.interrupted())throw new CancellationException();
            left=deadline-System.nanoTime();
        }
        maxLag=Math.max(maxLag,(int)(-left/1_000_000L));
        if(!fixedFrames&&maxLag>2000)throw new Problem("媒体调度落后超过 2 秒");
    }

    // 避免一次等待消耗大半个周期，也避免长时间忙等。以同一绝对点重算，最后不足 4.5 ms 主动等待。
    private void waitForFrame(long deadline,long left)throws IOException{
        if(darwin!=null&&darwin.active())darwin.pause(deadline,left);
        else if(MAC&&left>=4_500_000L){
            if(timer==null)timer=Selector.open();
            selected=System.nanoTime();
            timer.select(Math.min(6,(left-3_500_000L)/1_000_000L));
            returned=System.nanoTime();
            selections++;
        }
        else if(!MAC&&left>300_000L)LockSupport.parkNanos(left-200_000L);
        else Thread.onSpinWait();
    }

    /** 只读最后一次内核等待。负值表示该边界未使用本机定时器。 */
    public int waits(){return darwin==null?0:darwin.waits();}
    public long enteredUs(){return waits()==0?-1:(darwin.entered()-started)/1000;}
    public long returnedUs(){return waits()==0?-1:(darwin.returned()-started)/1000;}
    public long resumedUs(){return waits()==0?-1:(darwin.resumed()-started)/1000;}
    public long calibrationNs(){return darwin==null?0:darwin.calibrationNs();}

    public int selections(){return selections;}
    public long selectedUs(){return selections==0?-1:(selected-started)/1000;}
    public long selectReturnedUs(){return selections==0?-1:(returned-started)/1000;}

    public int javaPriority(){return Thread.currentThread().getPriority();}
    public int lag(){return maxLag;}

    @Override public void close()throws IOException{
        try{if(darwin!=null)darwin.close();}
        finally{
            try{if(timer!=null)timer.close();}
            finally{
                if(owner!=null){
                    if(!owner.isVirtual())owner.setPriority(oldPriority);
                    owner=null;
                }
            }
        }
    }
}
