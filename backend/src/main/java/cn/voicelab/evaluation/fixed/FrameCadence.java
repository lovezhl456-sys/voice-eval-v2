package cn.voicelab.evaluation.fixed;

import java.util.Arrays;

/** 只在媒体线程写入预分配数组。帧坐标不因滞后而改变，最后的挂断也占一个边界。 */
final class FrameCadence {
    static final long PERIOD=20_000_000L;
    static final long MIN_SPACING=18_000_000L;
    static final long RECEIVE_LEAD=5_000_000L;
    private final long[] wake,prepared,dispatch,handedOff;
    private int size,written;
    private String clock="NOT_STARTED";

    FrameCadence(int count){
        wake=new long[count+1];prepared=new long[count+1];dispatch=new long[count+1];
        handedOff=new long[count];
    }

    // 迟到后仍按原始时点检查，不在下个边界连续挤出两包。正常发送不累积每次写包的耗时。
    static long due(int frame,long previous){
        long plan=frame*PERIOD;
        return frame==0?plan:Math.max(plan,previous+MIN_SPACING);
    }
    static long limit(int frame,int guardMs){return frame*PERIOD+guardMs*1_000_000L;}
    void clock(String value){clock=value;}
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
