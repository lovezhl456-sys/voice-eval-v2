package cn.voicelab.phone;

import cn.voicelab.control.TraceLog.PhoneLeg;
import java.nio.ByteBuffer;
import java.util.List;

// 完全在内存中注入包与信令时间。使用正式接收器的校验、解码和统计，不接受目标或报文参数。
public final class PhoneChecks {
    public record Example(String key,String title,List<PhoneLeg> phone) {}
    public record Result(int version,List<Example> cases) {}
    private PhoneChecks(){}

    public static Result run(){
        return new Result(1,List.of(
                new Fixture(0).silence(10).voice(10).finish("CLEAN","PCMU 前导静音 200 ms"),
                new Fixture(8).silence(12).finish("SILENT","PCMA 全程静音"),
                new Fixture(8).invalid().voice(10).finish("BAD_FIRST","首个 RTP 包长度不足"),
                new Fixture(0).order().finish("ORDER","回绕、缺口与乱序回补"),
                new Fixture(8).voice(10).bye().voice(11).finish("AFTER_BYE","挂断后仍有媒体"),
                new Fixture(0).finish("NO_MEDIA","接通后无媒体"),
                new Fixture(0).invalid().invalid().finish("INVALID","只有不可解码的包"),
                new Fixture(0).voice(10).finish("NO_ACK","未收到挂断确认",false)
        ));
    }

    private static final class Fixture {
        private final int payload;
        private long now;
        private int frame;
        private boolean ended;
        private final PhoneObservation watch=new PhoneObservation("caller",()->now);
        private final RtpDecoder decoder;

        Fixture(int payload){
            this.payload=payload;
            decoder=new RtpDecoder(payload,watch);
            now=5_000_000L;watch.invite();
            now=145_000_000L;watch.connected();
        }
        Fixture silence(int count){
            for(int i=0;i<count;i++)packet(i,0);
            return this;
        }
        Fixture voice(int seq){return packet(seq,1200);}
        Fixture order(){
            for(int seq:new int[]{65533,65535,65534,65534,0,4,1,4,5})voice(seq);
            return this;
        }
        Fixture invalid(){return receive(ByteBuffer.allocate(11));}
        private Fixture packet(int seq,int level){
            var packet=ByteBuffer.allocate(172);
            packet.put((byte)0x80).put((byte)payload).putShort((short)seq).putInt(seq*160).putInt(1);
            while(packet.hasRemaining())packet.put(G711.encode((short)level,payload));
            return receive(packet.flip());
        }
        private Fixture receive(ByteBuffer packet){
            watch.frame(frame);
            decoder.decode(packet);
            now+=20_000_000L;
            frame+=20;
            return this;
        }
        Fixture bye(){
            watch.frame(frame);
            watch.bye();
            ended=true;
            now+=20_000_000L;
            frame+=20;
            return this;
        }
        Example finish(String key,String title){return finish(key,title,true);}
        Example finish(String key,String title,boolean ack){
            if(!ended)bye();
            if(ack)watch.byeAck();
            watch.tailObserved();
            return new Example(key,title,List.of(watch.snapshot()));
        }
    }
}
