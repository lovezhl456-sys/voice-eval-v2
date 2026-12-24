package cn.voicelab.systems;

import cn.voicelab.audio.Audio;
import cn.voicelab.control.Timeline;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class DownlinkTest {
    @Test void boundariesFollowPlaybackAndDiscardedPacketsNeverPlay(){
        var log=new Timeline();
        var q=new Downlink();
        var source=new short[480];
        Arrays.fill(source,(short)1500);
        var voice=Base64.getEncoder().encodeToString(Audio.raw(source));
        q.audio(voice,"old");q.clear();
        q.audio(voice,"one");q.audio(voice,"one");q.audio(voice,"two");
        assertTrue(log.events().isEmpty());
        for(int t=0;t<60;t+=20){
            log.at(t);
            var pcm=q.frame(log);
            assertEquals(320,pcm.length);
            assertEquals(1500,pcm[0]);assertEquals(1500,pcm[319]);
        }
        assertEquals(List.of(0,40),log.events().stream().map(Timeline.Event::ms).toList());
        assertFalse(q.available());
        assertEquals(0,q.frame(log)[0]);
    }
}
