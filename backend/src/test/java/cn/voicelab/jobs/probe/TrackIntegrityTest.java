package cn.voicelab.jobs.probe;
import cn.voicelab.audio.Audio;
import cn.voicelab.common.Json;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class TrackIntegrityTest {
    private static final byte[] WAV=Audio.wav(new short[320]);
    private static TrackStore.Stored source(byte[] wav,String digest,String state){
        return new TrackStore.Stored("CALLER","PARTIAL",320,digest,11L,"",state,digest,320,wav);
    }
    private static ProbeTracks.Track track(String role,String grade){
        return new ProbeTracks.Track(role,grade,320,"hash",2L,List.of(12),"",null);
    }
    @Test void missingAndCorruptedRemainDifferent(){
        String hash=Json.hash(WAV);
        assertEquals("MISSING",ProbeTracks.inspect(source(null,hash,"PARTIAL")).state());
        assertEquals("MISSING",ProbeTracks.inspect(source(null,hash,null)).state());
        assertEquals("CORRUPT",ProbeTracks.inspect(source(WAV,"wrong","PARTIAL")).state());
        byte[] invalid=WAV.clone();
        invalid[0]=0;
        assertEquals("CORRUPT",ProbeTracks.inspect(source(invalid,Json.hash(invalid),"PARTIAL")).state());
    }
    @Test void availabilityRestoredWithoutExtendingTheOriginalRange(){
        var restored=ProbeTracks.inspect(source(WAV,Json.hash(WAV),"CORRUPT"));
        assertTrue(restored.valid());assertTrue(restored.changed());
        assertEquals(320,restored.pcm().length);
        assertEquals("PARTIAL",restored.state());
    }
    @Test void aggregateReflectsPlayableOriginalsAndMix(){
        var l=track("CALLER","READY");var r=track("REMOTE","READY");var mix=track("MIX","READY");
        assertEquals("READY",ProbeTracks.recording(List.of(l,r,mix)));
        assertEquals("PARTIAL",ProbeTracks.recording(List.of(l,r)));
        assertEquals("PARTIAL",ProbeTracks.recording(List.of(l,track("REMOTE","MISSING"),mix)));
        assertEquals("FAILED",ProbeTracks.recording(List.of(track("CALLER","MISSING"),track("MIX","CORRUPT"))));
    }
}
