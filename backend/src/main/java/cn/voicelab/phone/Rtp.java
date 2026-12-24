package cn.voicelab.phone;

import java.io.IOException;
import java.net.*;
import java.nio.*;
import java.nio.channels.DatagramChannel;
import java.util.concurrent.ThreadLocalRandom;
import cn.voicelab.audio.Audio;
import cn.voicelab.common.Problem;

// 仅接受协商的 IP、端口、SSRC 及静态 G.711 载荷。顺序判断按 16 位环绕处理。
final class Rtp implements AutoCloseable {
    private final DatagramChannel socket;
    private final int ssrc=ThreadLocalRandom.current().nextInt();
    private int seq=ThreadLocalRandom.current().nextInt(65536);
    private int stamp=ThreadLocalRandom.current().nextInt();
    private int pt, source, latest=-1;
    private final ByteBuffer packet=ByteBuffer.allocate(2048);
    private final ByteBuffer tx=ByteBuffer.allocate(172);
    int sent, received, missing, discarded;

    Rtp(String bind,int port) throws IOException {
        socket=DatagramChannel.open(StandardProtocolFamily.INET);
        try { socket.bind(new InetSocketAddress(bind,port)).configureBlocking(false); }
        catch(IOException ex){socket.close();throw ex;}
    }
    int port(){return socket.socket().getLocalPort();}
    void connect(Sip.Media remote) throws IOException {
        pt=remote.payload();
        socket.connect(new InetSocketAddress(remote.address(),remote.port()));
    }
    void send(short[] voice) throws IOException {
        tx.clear().put((byte)0x80).put((byte)(pt | (sent==0?128:0))).putShort((short)seq++)
                .putInt(stamp).putInt(ssrc);
        for(int i=0;i<320;i+=2)tx.put(G711.encode((short)((voice[i]+voice[i+1])/2),pt));
        stamp+=160;
        tx.flip();
        if(socket.write(tx)!=172)throw new Problem("RTP 发送失败");
        sent++;
    }
    short[] receive() throws IOException {
        for(int n=0; n<12; n++){
            packet.clear();
            if(socket.read(packet)<=0) break;
            packet.flip();
            if(packet.remaining()<12){discarded++;continue;}
            int flags=packet.get()&255;
            int type=packet.get()&127;
            int count=packet.getShort()&65535;
            packet.getInt();
            int id=packet.getInt();
            int offset=12+(flags&15)*4;
            if((flags>>6)!=2 || type!=pt || (latest!=-1 && id!=source) || offset>packet.limit()){
                discarded++;continue;
            }
            if((flags&16)!=0){
                if(offset+4>packet.limit()){discarded++;continue;}
                offset+=4+4*(packet.getShort(offset+2)&65535);
            }
            int pad=(flags&32)!=0?(packet.get(packet.limit()-1)&255):0;
            if(packet.limit()-offset-pad!=160){discarded++;continue;}
            int distance=(count-latest)&65535;
            if(latest!=-1 && (distance==0 || distance>=32768)){discarded++;continue;}
            if(latest!=-1) missing+=distance-1;
            source=id; latest=count; received++;
            packet.position(offset);
            short[] pcm=new short[Audio.SAMPLES];
            for(int i=0;i<320;i+=2)pcm[i]=pcm[i+1]=G711.decode(packet.get(),pt);
            return pcm;
        }
        return new short[Audio.SAMPLES];
    }
    String summary() {
        return (pt==0?"PCMU":"PCMA")+" · 发送 "+sent+" 包，收到 "+received+" 包，序号缺口 "+missing+"，丢弃 "+discarded;
    }
    @Override public void close(){try{socket.close();}catch(IOException ignored){}}
}
