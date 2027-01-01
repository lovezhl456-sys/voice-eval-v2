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
    @Test void waveformFailureDoesNotChangeAnOriginalsAvailability(){
        var caller=new ProbeTracks.Track("CALLER","READY",320,Json.hash(WAV),2L,List.of(),"",null);
        var remote=track("REMOTE","READY");
        var mix=track("MIX","READY");
        assertEquals("READY",ProbeTracks.recording(List.of(caller,remote,mix)));
        assertEquals("PARTIAL",ProbeTracks.recording(List.of(caller,track("REMOTE","PARTIAL"),mix)));
        assertEquals("PARTIAL",ProbeTracks.recording(List.of(caller,track("REMOTE","CORRUPT"),mix)));
    }
    @Test void onlyCompleteValidBinsCanRepresentSilence(){
        assertEquals(List.of(0),TrackStore.waveform("[0]",320));
        assertEquals(List.of(0,32768),TrackStore.waveform("[0,32768]",321));
        assertTrue(TrackStore.waveform(null,320).isEmpty());
        for(var value:List.of("","[]","null","{}","[12","[0,0]","[null]","[-1]","[32769]","[0.5]","[\"2\"]"))
            assertTrue(TrackStore.waveform(value,320).isEmpty(),value);
        var longTrack=Collections.nCopies(898,0);
        assertEquals(longTrack,TrackStore.waveform(Json.write(longTrack),22*16000));
    }
}
