package cn.voicelab.phone;

import cn.voicelab.common.*;
import cn.voicelab.systems.probe.OutboundRoute;
import java.net.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class FixedMediaTest {
    @Test void earlyRemoteNeedsActualMatchingWrite()throws Exception{
        var pcm=new short[320*8];
        Arrays.fill(pcm,7*320,8*320,(short)4000);
        try(var sink=new DatagramSocket(new InetSocketAddress("127.0.0.1",0));
            var m=new FixedMedia("127.0.0.1",0,8,pcm)){
            m.connect(Sip.media(Sip.sdp("127.0.0.1",sink.getLocalPort(),8),"127.0.0.1"));
            for(int i=0;i<8;i++){
                m.prepare(i);
                if(i<7)assertTrue(m.send(i,System.nanoTime()+1_000_000_000L));
                var b=java.nio.ByteBuffer.allocate(172);
                b.put((byte)128).put((byte)8).putShort((short)i).putInt(i*160).putInt(42);
                while(b.hasRemaining())b.put(G711.encode((short)(i==7?4000:0),8));
                assertTrue(m.accept(b.flip(),i*20000L,Math.min(i+1,7)));
            }
            assertEquals(140,m.status().firstVoiceMs());
            assertNull(m.capture().rx().firstBothMs());
            assertEquals(7*320,m.capture().caller().length);
            assertFalse(m.send(7,System.nanoTime()-1));
            assertNull(m.status().firstBothMs());
            assertTrue(m.send(7,System.nanoTime()+1_000_000_000L));
            assertEquals(140,m.capture().rx().firstBothMs());
        }
    }
    @Test void receiptBlocksRetainOnlyCommittedInputAndActualPacket(){
        var evidence=new FrameReceipts(34);
        short[] raw=new short[34*320];
        byte[] datagram=new byte[172];
        for(int i=0;i<33;i++){
            Arrays.fill(raw,(short)(100+i));
            evidence.reserve(i,raw);
            Arrays.fill(raw,(short)-1);
            Arrays.fill(datagram,12,172,(byte)(20+i));
            long start=System.nanoTime();
            evidence.retain(java.nio.ByteBuffer.wrap(datagram));
            assertTrue(start<=evidence.pcmAt()&&evidence.pcmAt()<=evidence.wireAt());
        }
        evidence.reserve(33,raw);
        Arrays.fill(datagram,(byte)0);
        var actual=evidence.caller(33);
        var payload=evidence.payload(33);
        assertEquals(33*320,actual.length);
        assertEquals(33*160,payload.length);
        for(int i=0;i<actual.length;i++)assertEquals(100+i/320,actual[i]);
        for(int i=0;i<payload.length;i++)assertEquals(20+i/160,payload[i]);
    }
    @Test void registeredSeparateMediaIpAndOnlyWrittenFrames()throws Exception{
        // 信令地址只用于核对冻结修订，实际 RTP 在 127.0.0.1 上收发，不需要系统新增回环别名。
        var fields=new OutboundRoute.Fields("分离端","隔离","127.0.0.2",65000,"11","SIP_UDP","PCMA","127.0.0.1",true,null,0,null);
        var target=OutboundRoute.normalize("split",1,fields,null);
        short[] samples=new short[640];Arrays.fill(samples,(short)2048);
        try(var receiver=new DatagramSocket(new InetSocketAddress(target.mediaIp(),0));
            var transport=new FixedMedia(target.mediaIp(),0,8,samples)){
            receiver.setSoTimeout(2000);
            String sdp=Sip.sdp(target.mediaIp(),receiver.getLocalPort(),8);
            assertThrows(Problem.class,()->Sip.media(sdp,target.ip()));
            var media=Sip.media(sdp,target.mediaIp());
            assertNotEquals(target.ip(),media.address());
            transport.connect(media);
            assertEquals(0,transport.capture().caller().length);
            var start=System.nanoTime();
            transport.prepare(0);
            assertFalse(transport.send(0,start-1));
            assertEquals(0,transport.capture().caller().length);
            assertTrue(transport.send(0,System.nanoTime()+1_000_000_000L));
            assertTrue(transport.handedOff()>=start);
            var packet=new DatagramPacket(new byte[200],200);
            receiver.receive(packet);
            assertEquals(172,packet.getLength());
            receiver.send(packet);
            for(int i=0;i<200&&transport.status().decoded()==0;i++){
                transport.receive(start);
                Thread.sleep(1);
            }
            assertThrows(IllegalStateException.class,()->transport.send(0,System.nanoTime()+1_000_000_000L));
            assertThrows(IllegalStateException.class,()->transport.prepare(0));
            Arrays.fill(samples,(short)0);
            var actual=transport.capture();
            assertEquals(320,actual.caller().length);
            assertEquals(2048,actual.caller()[319]);
            assertEquals(320,actual.remote().length);
            assertEquals(1,actual.rx().decoded());
            assertEquals(Json.hash(Arrays.copyOfRange(packet.getData(),12,172)),actual.payloadHash());
            System.out.printf("独立地址核对 SIP %s，SDP+RTP %s:%d，接收 %d 包，实发留存 %d 点，载荷 %s%n",
                target.uri(),media.address(),media.port(),actual.rx().decoded(),actual.caller().length,actual.payloadHash());
        }
    }
}
