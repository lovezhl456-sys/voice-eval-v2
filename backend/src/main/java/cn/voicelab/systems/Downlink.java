package cn.voicelab.systems;

import cn.voicelab.audio.Audio;
import cn.voicelab.control.Timeline;
import java.util.*;
import static cn.voicelab.common.Problem.require;

// 网络帧和播放帧不必等长。只按媒体时钟取帧，撤销时连同不足一帧的尾部一起清理。
final class Downlink {
    private record Chunk(String reply,short[] samples) {}
    private final ArrayDeque<Chunk> frames=new ArrayDeque<>();
    private String playing="";
    private int offset,size;
    synchronized void audio(String base64,String reply) {
        short[] samples=Audio.convert(Audio.unpack(Base64.getDecoder().decode(base64)),24000,16000);
        require(size+samples.length<=16000*36,"实时下行积压超过限制");
        if(samples.length>0){frames.add(new Chunk(reply,samples));size+=samples.length;}
    }
    synchronized void clear(){frames.clear();offset=0;size=0;}
    synchronized boolean available(){return size>0;}
    synchronized short[] frame(Timeline log){
        short[] y=new short[Audio.SAMPLES];
        for(int i=0; i<y.length && !frames.isEmpty();) {
            var head=frames.peek();
            if(!head.reply().isBlank() && !playing.equals(head.reply())){
                playing=head.reply();
                log.add("play.start","新回答进入播放帧");
            }
            var chunk=head.samples();
            int n=Math.min(y.length-i,chunk.length-offset);
            System.arraycopy(chunk,offset,y,i,n);
            size-=n; i+=n; offset+=n;
            if(offset==chunk.length){frames.remove();offset=0;}
        }
        return y;
    }
}
