package cn.voicelab.replay.engine;

import cn.voicelab.control.MediaClock;
import java.util.function.IntConsumer;

/** 按媒体坐标推进，先处理前一帧写完至下一帧开始之间的回调。 */
final class VirtualClock implements MediaClock {
    private int frame;
    private final IntConsumer previous;
    VirtualClock(IntConsumer previous){this.previous=previous;}
    @Override public void tick(int ms){
        if(ms!=frame*20)throw new IllegalStateException("媒体帧不连续");
        if(frame>0)previous.accept(frame-1);
        frame++;
    }
    public int lag(){return 0;}
}
