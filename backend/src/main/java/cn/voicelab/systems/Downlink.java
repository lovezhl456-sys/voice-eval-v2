package cn.voicelab.systems;

import cn.voicelab.audio.Audio;
import java.util.*;
import static cn.voicelab.common.Problem.require;

// 网络帧和播放帧不必等长。只按媒体时钟取帧，撤销时连同不足一帧的尾部一起清理。
final class Downlink {
    private final ArrayDeque<short[]> frames=new ArrayDeque<>();
    private int offset,size;
    synchronized void audio(String base64) {
        short[] samples=Audio.convert(Audio.unpack(Base64.getDecoder().decode(base64)),24000,16000);
        require(size+samples.length<=16000*36,"实时下行积压超过限制");
        if(samples.length>0){frames.add(samples);size+=samples.length;}
    }
    synchronized void clear(){frames.clear();offset=0;size=0;}
    synchronized boolean available(){return size>0;}
    synchronized short[] frame(){
        short[] y=new short[Audio.SAMPLES];
        for(int i=0; i<y.length && !frames.isEmpty();) {
            var chunk=frames.peek();
            int n=Math.min(y.length-i,chunk.length-offset);
            System.arraycopy(chunk,offset,y,i,n);
            size-=n; i+=n; offset+=n;
            if(offset==chunk.length){frames.remove();offset=0;}
        }
        return y;
    }
}
