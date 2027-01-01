package cn.voicelab.phone;

import java.nio.ByteBuffer;
import java.util.Arrays;

/**
 * 每块保存 16 包的独立实发证据，避免在开始通话时为整通证据申请大对象。
 * 准备期只暂存原样点并清空待写槽，真正写出后才从暂存区和实际数据包留证。
 */
final class FrameReceipts {
    private static final int BLOCK=16, PCM=320, PAYLOAD=160;
    private final short[] pending=new short[PCM];
    private final short[][] audio;
    private final byte[][] wire;
    private int block,offset;
    private long pcmAt,wireAt;

    FrameReceipts(int frames){
        int size=(frames+BLOCK-1)/BLOCK;
        audio=new short[size][BLOCK*PCM];
        wire=new byte[size][BLOCK*PAYLOAD];
    }
    void reserve(int index,short[] original){
        block=index/BLOCK;
        offset=index%BLOCK;
        // 在等待前访问本帧来源与两个目标区，减少提交后首次访问冷页的机会。
        System.arraycopy(original,index*PCM,pending,0,PCM);
        Arrays.fill(audio[block],offset*PCM,(offset+1)*PCM,(short)0);
        Arrays.fill(wire[block],offset*PAYLOAD,(offset+1)*PAYLOAD,(byte)0);
    }
    void retain(ByteBuffer packet){
        System.arraycopy(pending,0,audio[block],offset*PCM,PCM);
        pcmAt=System.nanoTime();
        packet.get(12,wire[block],offset*PAYLOAD,PAYLOAD);
        wireAt=System.nanoTime();
    }
    long pcmAt(){return pcmAt;}
    long wireAt(){return wireAt;}

    // 只由读到 written 发布值的接收线程或封存线程调用，绝不读取预备槽。
    boolean voiced(int index){
        var samples=audio[index/BLOCK];
        long sum=0;
        int start=index%BLOCK*PCM;
        for(int i=start;i<start+PCM;i++)sum+=(long)samples[i]*samples[i];
        return sum>=320L*320*320;
    }

    short[] caller(int written){
        var result=new short[written*PCM];
        for(int i=0;i<written;i+=BLOCK){
            System.arraycopy(audio[i/BLOCK],0,result,i*PCM,Math.min(BLOCK,written-i)*PCM);
        }
        return result;
    }
    byte[] payload(int written){
        var result=new byte[written*PAYLOAD];
        for(int i=0;i<written;i+=BLOCK){
            System.arraycopy(wire[i/BLOCK],0,result,i*PAYLOAD,Math.min(BLOCK,written-i)*PAYLOAD);
        }
        return result;
    }
}
