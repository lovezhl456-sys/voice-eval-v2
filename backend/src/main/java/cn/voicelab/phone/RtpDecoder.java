package cn.voicelab.phone;

import cn.voicelab.audio.Audio;
import java.nio.ByteBuffer;

// 原 20 ms G.711 接收判据。合成验证也走此入口，统计不能改变接收器的返回值。
final class RtpDecoder {
    private final PhoneObservation watch;
    private final int pt;
    private int source,latest=-1;
    int received,missing,discarded;

    RtpDecoder(int pt,PhoneObservation watch){
        this.watch=watch;
        this.pt=pt;
        watch.codec(pt);
    }

    short[] decode(ByteBuffer packet){
        watch.packet();
        if(packet.remaining()<12)return invalid();
        int flags=packet.get()&255;
        int type=packet.get()&127;
        int count=packet.getShort()&65535;
        packet.getInt();
        int id=packet.getInt();
        int offset=12+(flags&15)*4;
        if((flags>>6)!=2||type!=pt||(latest!=-1&&id!=source)||offset>packet.limit())return invalid();
        if((flags&16)!=0){
            if(offset+4>packet.limit())return invalid();
            offset+=4+4*(packet.getShort(offset+2)&65535);
        }
        int pad=(flags&32)!=0?(packet.get(packet.limit()-1)&255):0;
        if(packet.limit()-offset-pad!=160)return invalid();

        int distance=(count-latest)&65535;
        if(latest!=-1&&(distance==0||distance>=32768)){
            discarded++;
            watch.sequence.discarded(distance);
            return null;
        }
        if(latest!=-1)missing+=distance-1;
        source=id;
        latest=count;
        received++;
        watch.sequence.advanced(count,distance);
        packet.position(offset);
        short[] pcm=new short[Audio.SAMPLES];
        for(int i=0;i<320;i+=2)pcm[i]=pcm[i+1]=G711.decode(packet.get(),pt);
        watch.decoded(pcm);
        return pcm;
    }

    private short[] invalid(){
        discarded++;
        watch.invalid();
        return null;
    }
}
