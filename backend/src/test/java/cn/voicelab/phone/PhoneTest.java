package cn.voicelab.phone;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Problem;
import cn.voicelab.control.*;
import cn.voicelab.systems.*;
import java.math.BigDecimal;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PhoneTest {
    @Test void codecsAndNegotiation() {
        for (int pt:new int[]{0,8}) {
            for (int k=-32768;k<=32767;k+=7) {
                int actual=G711.decode(G711.encode((short)k,pt),pt);
                assertTrue(Math.abs(actual-k)<=650);
            }
            String offer=Sip.sdp("127.0.0.1",46904,pt);
            assertEquals(pt,Sip.media(offer,"127.0.0.1").payload());
            assertThrows(Problem.class,()->Sip.media(offer,"127.0.0.2"));
            assertThrows(Problem.class,()->Sip.media(offer.replace("AVP "+pt,"AVP 96"),"127.0.0.1"));
        }
    }

    @Test void realLoopback() throws java.io.IOException {
        var phone=new Phones(new PhoneConfig(15248,"127.0.0.1","127.0.0.1","127.0.0.1",46910,"","9928"),new Connections());
        var config=new Target.Config("","","","","","",200,80,120,0,BigDecimal.ZERO);
        var echo=new Target("test","echo","1","ECHO",config,true);
        for(boolean a:new boolean[]{false,true}){
            var log=new Timeline();
            log.trace.observe("loopback");
            int voiced=0;
            short[] sample=Audio.tone(410,true);
            try(var call=phone.dial(echo,log,()->false,"",a);Clock clock=new Clock()){
                for(int ms=0;ms<1300;ms+=20){
                    clock.tick(ms);log.at(ms);
                    if(Audio.level(call.tick(Audio.frame(sample,ms*16)))>120) voiced++;
                }
            }
            log.check();
            var sides=log.trace.snapshot().phone();
            assertEquals(2,sides.size());
            assertEquals("caller",sides.getFirst().side());
            assertEquals("callee",sides.getLast().side());
            for(var leg:sides){
                assertEquals(a?"PCMA":"PCMU",leg.codec());
                assertTrue(leg.signal().connectedMs()>=leg.signal().inviteMs());
                assertTrue(leg.signal().byeMs()>=leg.signal().connectedMs());
                assertNotNull(leg.signal().byeAckMs());
                assertTrue(leg.media().firstPacketMs()<=leg.media().firstDecodedMs());
                assertTrue(leg.media().firstDecodedMs()<=leg.media().firstVoiceMs());
                assertTrue(leg.media().firstVoiceMs()<=leg.media().lastPacketMs());
                assertTrue(leg.packets().decoded()>0);
                assertNull(leg.packets().afterBye(),"原连接挂断后不额外收包");
            }
            assertTrue(voiced>=11,"未收到足够回声帧 "+voiced);
            for(String type:new String[]{"sip.ack","sip.bye","sip.connected","rtp.received","rtp.summary","play.end"})
                assertTrue(log.events().stream().anyMatch(e->e.type().equals(type)),type);
        }
    }
}
