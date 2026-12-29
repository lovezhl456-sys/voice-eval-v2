package cn.voicelab.systems;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.control.Timeline;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Base64;
import java.util.function.IntUnaryOperator;

// 跨包测试只提供合成输入和真实媒体操作。样点预期由各用例独立指定。
public final class SyntheticDownlink {
    public final Timeline log=new Timeline();
    public final PlayoutMeter meter;
    final Downlink queue;
    final ResponseTrace trace;
    private String active="";

    public SyntheticDownlink(){
        log.trace.observe("direct");
        log.trace.measurePlayout(PlayoutMeter.Transport.STREAM);
        log.at(0);log.trace.input(1);
        meter=log.trace.playout();
        queue=new Downlink(meter);
        trace=new ResponseTrace(log.trace,"stream");
    }
    static String packet(int length,IntUnaryOperator at){
        var data=ByteBuffer.allocate(length*2).order(ByteOrder.LITTLE_ENDIAN);
        for(int i=0;i<length;i++)data.putShort((short)at.applyAsInt(i));
        return Base64.getEncoder().encodeToString(data.array());
    }
    public void start(String id){active=id;trace.start(id);}
    public void send(int length,int value){queue.audio(packet(length,i->value),active,trace);}
    public void done(){trace.done(active);active="";}
    public boolean busy(){return !active.isEmpty()||queue.available();}
    void clear(PlayoutMeter.Removal cause){
        queue.clear(cause,trace.cancel(active),log.now());
        active="";
    }
    public short[] take(){return queue.frame(log);}
    public void written(){meter.written(320);}
    short[] record(){var pcm=take();written();return pcm;}
    PlayoutMeter.Snapshot stop(){
        meter.seal(log.now()+20,"WINDOW",busy());
        return meter.snapshot();
    }
}
