package cn.voicelab.evaluation.fixed;

import cn.voicelab.control.Clock;
import java.util.Arrays;

/** 只在媒体线程写入预分配数组。帧坐标不因滞后而改变，最后的挂断也占一个边界。 */
final class FrameCadence {
    static final long PERIOD=20_000_000L;
    static final long MIN_SPACING=18_000_000L;
    private final long[] entry,returned,resumed;
    private final int[] waits,selections;
    private final long[] selected,selectReturned;
    private final long[] pcm,wire,prepare,cpu;
    private final java.lang.management.ThreadMXBean threads=java.lang.management.ManagementFactory.getThreadMXBean();
    private final boolean measureCpu=threads.isCurrentThreadCpuTimeSupported()&&threads.isThreadCpuTimeEnabled();
    private int preparedFrames;
    private long calibrationNs;
    private int javaPriority;
    private final long[] wake,prepared,dispatch,handedOff,receive,observe,beforeWrite;
    private int size,written,attempted;
    private String clock="NOT_STARTED";

    FrameCadence(int count){
        cpu=new long[count];pcm=new long[count];wire=new long[count];prepare=new long[count];
        entry=new long[count+1];returned=new long[count+1];resumed=new long[count+1];
        waits=new int[count+1];selections=new int[count+1];
        selected=new long[count+1];selectReturned=new long[count+1];
        wake=new long[count+1];prepared=new long[count+1];dispatch=new long[count+1];
        handedOff=new long[count];beforeWrite=new long[count];
        receive=new long[count+1];observe=new long[count+1];
        Arrays.fill(receive,-1);Arrays.fill(observe,-1);
    }

    // 迟到后仍按原始时点检查，不在下个边界连续挤出两包。正常发送不累积每次写包的耗时。
    static long due(int frame,long previous){
        long plan=frame*PERIOD;
        return frame==0?plan:Math.max(plan,previous+MIN_SPACING);
    }
    static long limit(int frame,int guardMs){return frame*PERIOD+guardMs*1_000_000L;}
    void receive(int frame,long at){receive[frame]=at/1000;}
    void observe(int frame,long at){observe[frame]=at/1000;}
    void attempt(int frame,long at){beforeWrite[frame]=at/1000;attempted=frame+1;}
    long[] receive(){return Arrays.copyOf(receive,size);}
    long[] observe(){return Arrays.copyOf(observe,size);}
    long[] beforeWrite(){return Arrays.copyOf(beforeWrite,attempted);}
    // 包住原写前检查、UDP 提交和实发留存。线程时间不可用时用负值，不能当成零消耗。
    long threadCpu(){return measureCpu?threads.getCurrentThreadCpuTime():-1;}
    void writeCpu(int frame,long begin){
        long end=threadCpu();
        cpu[frame]=begin<0||end<begin?-1:end-begin;
    }
    void prepared(int frame,long duration){prepare[frame]=duration;preparedFrames=frame+1;}
    void retained(int frame,long pcmNanos,long wireNanos){
        pcm[frame]=pcmNanos/1000;wire[frame]=wireNanos/1000;
    }
    FixedPlayback.ReceiptTrace receipts(){
        return new FixedPlayback.ReceiptTrace(Arrays.copyOf(prepare,preparedFrames),
                Arrays.copyOf(pcm,written),Arrays.copyOf(wire,written),Arrays.copyOf(cpu,written));
    }
    void timer(int frame,Clock source){
        clock=source.strategy();
        calibrationNs=source.calibrationNs();
        if(frame==0)javaPriority=source.javaPriority();
        waits[frame]=source.waits();
        selections[frame]=source.selections();
        selected[frame]=source.selectedUs();selectReturned[frame]=source.selectReturnedUs();
        entry[frame]=source.enteredUs();returned[frame]=source.returnedUs();resumed[frame]=source.resumedUs();
    }
    FixedPlayback.TimerTrace timer(){
        return new FixedPlayback.TimerTrace(calibrationNs,Arrays.copyOf(waits,size),
                Arrays.copyOf(entry,size),Arrays.copyOf(returned,size),Arrays.copyOf(resumed,size),
                Arrays.copyOf(selections,size),Arrays.copyOf(selected,size),Arrays.copyOf(selectReturned,size),javaPriority);
    }
    void boundary(int frame,long wakeNanos,long readyNanos,long dispatchNanos){
        wake[frame]=wakeNanos/1000;prepared[frame]=readyNanos/1000;dispatch[frame]=dispatchNanos/1000;
        size=frame+1;
    }
    // 仅成功写入的帧有交付时间。保护中止和挂断可能有派发时点，不是实发帧。
    void recordWrite(int frame,long elapsedNanos){
        if(frame!=written||frame>=size||frame>=handedOff.length)
            throw new IllegalStateException("实发时点与派发次序不符");
        handedOff[written++]=elapsedNanos/1000;
    }
    long[] handedOff(){return Arrays.copyOf(handedOff,written);}
    String clock(){return clock;}
    long[] wake(){return Arrays.copyOf(wake,size);}
    long[] ready(){return Arrays.copyOf(prepared,size);}
    long[] dispatch(){return Arrays.copyOf(dispatch,size);}
}
