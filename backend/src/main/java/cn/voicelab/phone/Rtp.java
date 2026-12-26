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
    private final PhoneObservation watch;
    private RtpDecoder decoder;
    private int pt;
    private final ByteBuffer packet=ByteBuffer.allocate(2048);
    private final ByteBuffer tx=ByteBuffer.allocate(172);
    int sent;
    int received(){return decoder==null?0:decoder.received;}

    Rtp(String bind,int port,PhoneObservation watch) throws IOException {
        this.watch=watch;
        socket=DatagramChannel.open(StandardProtocolFamily.INET);
        try { socket.bind(new InetSocketAddress(bind,port)).configureBlocking(false); }
        catch(IOException ex){socket.close();throw ex;}
    }
    int port(){return socket.socket().getLocalPort();}
    void connect(Sip.Media remote) throws IOException {
        pt=remote.payload();
        socket.connect(new InetSocketAddress(remote.address(),remote.port()));
        decoder=new RtpDecoder(pt,watch);
    }
    void send(short[] voice) throws IOException {
        tx.clear().put((byte)0x80).put((byte)(pt | (sent==0?128:0))).putShort((short)seq++)
                .putInt(stamp).putInt(ssrc);
        for(int i=0;i<320;i+=2)tx.put(G711.encode((short)((voice[i]+voice[i+1])/2),pt));
        stamp+=160;
        tx.flip();
        if(socket.write(tx)!=172)throw new Problem("RTP 发送失败");
        sent++;
        watch.sent();
    }
    short[] receive() throws IOException {
        for(int n=0; n<12; n++){
            packet.clear();
            if(socket.read(packet)<=0) break;
            packet.flip();
            short[] pcm=decoder.decode(packet);
            if(pcm!=null)return pcm;
        }
        return new short[Audio.SAMPLES];
    }
    String summary() {
        int received=received();
        int missing=decoder==null?0:decoder.missing;
        int discarded=decoder==null?0:decoder.discarded;
        return (pt==0?"PCMU":"PCMA")+" · 发送 "+sent+" 包，收到 "+received+" 包，序号缺口 "+missing+"，丢弃 "+discarded;
    }
    @Override public void close(){try{socket.close();}catch(IOException ignored){}}
}
