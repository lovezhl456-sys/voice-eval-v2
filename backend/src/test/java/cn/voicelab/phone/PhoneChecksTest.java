package cn.voicelab.phone;

import cn.voicelab.common.Json;
import cn.voicelab.control.Timeline;
import cn.voicelab.control.TraceLog;
import cn.voicelab.evaluation.Observation;
import java.nio.ByteBuffer;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PhoneChecksTest {
    private static TraceLog.PhoneLeg example(String key){
        return PhoneChecks.run().cases().stream().filter(c->c.key().equals(key))
                .findFirst().orElseThrow().phone().getFirst();
    }
    @Test void signalAndMediaAreIndependentAndSyntheticInputIsRepeatable(){
        assertEquals(PhoneChecks.run(),PhoneChecks.run());
        var leg=example("CLEAN");
        assertEquals(140,leg.signal().connectedMs()-leg.signal().inviteMs());
        assertEquals(0,leg.media().firstPacketMs());
        assertEquals(0,leg.media().firstDecodedMs());
        assertEquals(200,leg.media().firstVoiceMs());
        assertEquals(11,leg.packets().decoded());
        assertEquals(0,leg.packets().afterBye());
    }
    @Test void distinguishNoRtpInvalidPacketAndSilence(){
        var silent=example("SILENT");
        assertNull(silent.media().firstVoiceMs());
        assertEquals(12,silent.packets().decoded());
        assertEquals(List.of("SILENT"),silent.flags());
        var bad=example("BAD_FIRST");
        assertEquals(0,bad.media().firstPacketMs());
        assertEquals(20,bad.media().firstDecodedMs());
        assertEquals(20,bad.media().firstVoiceMs());
        assertEquals(1,bad.packets().invalid());
        assertEquals(List.of("NO_RTP"),example("NO_MEDIA").flags());
        var invalid=example("INVALID");
        assertNull(invalid.media().firstDecodedMs());
        assertTrue(invalid.flags().contains("UNDECODABLE"));
        assertFalse(invalid.flags().contains("SILENT"));
    }
    @Test void recoveryAndWrapDoNotChangeTheOriginalDecoderPolicy(){
        var packets=example("ORDER").packets();
        assertEquals(9,packets.received());
        assertEquals(5,packets.decoded());
        assertEquals(4,packets.gaps());
        assertEquals(2,packets.recovered());
        assertEquals(1,packets.reordered());
        assertEquals(1,packets.late());
        assertEquals(2,packets.duplicates());
        assertEquals(1,packets.wraps());
        assertEquals(0,packets.unclassified());
    }
    @Test void byeTailIsOnlyCountedWhenObserved(){
        var tail=example("AFTER_BYE");
        assertEquals(1,tail.packets().afterBye());
        assertTrue(tail.flags().contains("AFTER_BYE"));
        assertTrue(tail.media().lastPacketMs()>tail.media().byeMs());
        assertTrue(example("NO_ACK").flags().contains("NO_BYE_ACK"));
        var real=new PhoneObservation("caller");
        real.invite();real.connected();real.bye();
        assertNull(real.snapshot().media().byeMs());
        assertNull(real.snapshot().packets().afterBye());
        assertTrue(real.snapshot().flags().contains("POST_BYE_UNKNOWN"));
    }
    private static ByteBuffer packet(int seq,int ssrc){
        var b=ByteBuffer.allocate(172);
        b.put((byte)0x80).put((byte)0).putShort((short)seq).putInt(0).putInt(ssrc);
        while(b.hasRemaining())b.put(G711.encode((short)900,0));
        return b.flip();
    }
    @Test void boundedHistoryAndMalformedPacketsAreNeverGuessed(){
        var watch=new PhoneObservation("callee");watch.frame(20);
        var decoder=new RtpDecoder(0,watch);
        assertNotNull(decoder.decode(packet(2,5)));
        assertNull(decoder.decode(packet(1,5)));
        assertNull(decoder.decode(packet(3,6)));
        assertNull(decoder.decode(packet(3,5).put(0,(byte)0x90).putShort(14,(short)65535)));
        assertNotNull(decoder.decode(packet(300,5)));
        assertNull(decoder.decode(packet(2,5)));
        assertNull(decoder.decode(packet(300+32768,5)));
        var p=watch.snapshot().packets();
        assertEquals(3,p.unclassified());
        assertEquals(2,p.invalid());
        assertEquals(0,p.duplicates());
        assertEquals(297,p.gaps());
        assertEquals(decoder.missing,p.gaps());
        assertEquals(2,decoder.received);
        assertEquals(5,decoder.discarded);
    }
    @Test void oldAndNewTraceShapesRoundTripWithoutPhoneIdentifiers(){
        String legacy="""
            {"version":1,"observer":"sip","dropped":0,"legacyDropped":0,"points":[]}
            """;
        var old=Json.read(legacy,TraceLog.Snapshot.class);
        assertNull(old.phone());
        assertEquals(Json.parse(legacy),Json.parse(Json.write(old)));
        var timeline=new Timeline();
        timeline.trace.observe("sip");
        timeline.trace.phone(example("CLEAN"));
        var result=new Observation("PASS",true,200,null,2000,0,"","","",List.of(),List.of(),timeline.trace.snapshot());
        String json=Json.write(result);
        assertEquals(result,Json.read(json,Observation.class));
        assertFalse(json.contains("127.0.0.1"));
        assertFalse(json.contains("ssrc"));
        assertFalse(json.contains("Call-ID"));
    }
    @Test void offlinePcmuMatchesTelephonePairAveraging(){
        short[] input={-32768,32767,200,400,800};
        short[] output=G711.pcmuRoundTrip(input);
        assertArrayEquals(new short[]{-32768,32767,200,400,800},input);
        assertEquals(input.length,output.length);
        assertEquals(output[2],output[3]);
        assertEquals(G711.decode(G711.encode((short)300,0),0),output[2]);
        assertEquals(G711.decode(G711.encode((short)800,0),0),output[4]);
        assertEquals(0,G711.pcmuRoundTrip(new short[0]).length);
    }
}
