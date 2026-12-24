package cn.voicelab.labeling;

import java.util.*;
import java.nio.*;
import cn.voicelab.audio.Audio;
import cn.voicelab.common.Problem;
import static cn.voicelab.labeling.LabelPrediction.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class LabelPredictionTest {
    private final Meta meta=new Meta(1,"a".repeat(64),List.of(List.of(50,200)),"测试",260,120);
    @Test void doNotAverageAnUnassignedStereoPair(){
        byte[] wav=Audio.wav(new short[640]);
        ByteBuffer.wrap(wav).order(ByteOrder.LITTLE_ENDIAN).putShort(22,(short)2).putInt(28,64000).putShort(32,(short)4);
        assertEquals(320,Audio.decode(wav).length);
        assertThrows(Problem.class,()->Audio.labelInput(wav));
    }
    @Test void guessesNeverBecomeHumanOrApproved(){
        var part=new Part(100,460,"嗯",List.of(new Labels.Word("嗯",120,210)),"anchor",.99,List.of(new Pause(460,600,.99)));
        var d=draft(part,meta,820,"t",0,true);
        assertEquals("backchannel",d.path("intent").asText());
        assertEquals(100,d.path("overlapMs").asInt());assertEquals("pending",d.path("status").asText());
        assertTrue(d.path("machine").asBoolean());assertFalse(d.has("action"));assertFalse(d.path("risks").isEmpty());
    }
    @Test void incompleteEvidenceStaysUnknown(){
        var part=new Part(30,420,"",List.of(),"none",null,List.of());
        var d=draft(part,meta,500,"t",0,false);
        assertEquals("unknown",d.path("intent").asText());assertFalse(d.has("overlapMs"));assertFalse(d.has("endScore"));
        assertTrue(LabelEngine.energy(new short[5000]).isEmpty());
    }
    @Test void rejectBrokenWindowsAndLabels(){
        assertThrows(Problem.class,()->classify(Double.NaN));
        assertThrows(Problem.class,()->draft(new Part(60,200,"好",List.of(),"none",.2,
                List.of(new Pause(200,600,.99))),meta,400,"t",0,true));
        assertThrows(Problem.class,()->draft(new Part(60,200,"好",List.of(new Labels.Word("好",0,22)),"ctc",.2,
                List.of()),meta,400,"t",0,true));
        assertThrows(Problem.class,()->meta.validate(100));
    }
}
