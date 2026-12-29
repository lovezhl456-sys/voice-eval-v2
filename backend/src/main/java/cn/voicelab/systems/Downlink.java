package cn.voicelab.systems;

import cn.voicelab.audio.Audio;
import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.control.Timeline;
import cn.voicelab.control.TraceLog;
import java.util.*;
import static cn.voicelab.common.Problem.require;

// 网络帧和播放帧不必等长。只按媒体时钟取帧，撤销时连同不足一帧的尾部一起清理。
final class Downlink {
    private record Chunk(String reply,short[] samples,TraceLog.Generation owner) {}
    private final ArrayDeque<Chunk> frames=new ArrayDeque<>();
    private final PlayoutMeter meter;
    Downlink(){this(null);}
    Downlink(PlayoutMeter meter){this.meter=meter;}
    private static int number(TraceLog.Generation g){return g==null?0:g.number();}
    private String playing="";
    private int offset,size;
    void audio(String base64,String reply){audio(base64,reply,null);}
    synchronized void audio(String base64,String reply,ResponseTrace trace) {
        short[] source;
        try{
            source=Audio.unpack(Base64.getDecoder().decode(base64));
        }catch(RuntimeException error){
            if(meter!=null)meter.invalid();
            throw error;
        }
        enqueue(source.length,Audio.convert(source,24000,16000),reply,trace);
    }
    // 仅有归一化样点时跳过协议解码和换算，复用同一容量、归属、取帧及清除逻辑。
    synchronized void normalized(short[] samples,String reply,ResponseTrace trace){
        enqueue(samples.length,samples,reply,trace);
    }
    private void enqueue(int sourceSize,short[] samples,String reply,ResponseTrace trace){
        boolean fits=size+samples.length<=16000*36;
        var owner=trace==null||!fits||samples.length==0?null:trace.audio(reply);
        if(meter!=null)meter.decoded(sourceSize,samples.length,fits,number(owner));
        require(fits,"实时下行积压超过限制");
        if(samples.length>0){
            frames.add(new Chunk(reply,samples,owner));
            size+=samples.length;
        }
    }
    void clear(){clear(PlayoutMeter.Removal.CANCEL,null,-1);}
    synchronized void clear(PlayoutMeter.Removal cause,TraceLog.Generation generation,int at){
        if(meter!=null)meter.clear(cause,number(generation),at);
        frames.clear();offset=0;size=0;
    }
    synchronized boolean available(){return size>0;}
    synchronized short[] frame(Timeline log){
        short[] y=new short[Audio.SAMPLES];
        TraceLog.Generation owner=null;
        List<TraceLog.Generation> mixed=null;
        for(int i=0; i<y.length && !frames.isEmpty();) {
            var head=frames.peek();
            if(i>0&&owner!=head.owner()){
                if(mixed==null){mixed=new ArrayList<>(2);mixed.add(owner);}
                mixed.add(head.owner());
            }
            owner=head.owner();
            if(!head.reply().isBlank() && !playing.equals(head.reply())){
                playing=head.reply();
                log.trace.media(head.owner(),"playback","start","downlink");
                log.add("play.start","新回答进入播放帧");
            }
            var chunk=head.samples();
            int n=Math.min(y.length-i,chunk.length-offset);
            System.arraycopy(chunk,offset,y,i,n);
            if(meter!=null)meter.take(number(owner),n);
            if(log.observer!=null)log.observer.portion(number(owner),n);
            size-=n; i+=n; offset+=n;
            if(offset==chunk.length){frames.remove();offset=0;}
        }
        // 一个 20 ms 帧若拼接了两代声音，无法判明是哪一代起声。
        if(mixed==null)log.playout(owner,y);
        else log.mixedPlayout(mixed,y);
        if(log.observer!=null)log.observer.taken(y);
        return y;
    }
}
