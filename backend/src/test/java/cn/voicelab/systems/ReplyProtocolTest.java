package cn.voicelab.systems;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.control.Timeline;
import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import java.util.Arrays;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

class ReplyProtocolTest {
    private static final String OLD="local-old", NEXT="local-next";
    private static final String TONE=SyntheticDownlink.packet(480,i->1500);
    private final Timeline log=new Timeline();
    private final PlayoutMeter meter;
    private final RealtimeReplies fish;
    ReplyProtocolTest(){
        log.trace.observe("direct");log.trace.measurePlayout(PlayoutMeter.Transport.FISH);
        log.at(0);log.trace.input(1);
        meter=log.trace.playout();
        fish=new RealtimeReplies(log,new RealtimeEvidence(log));
    }
    private void send(String type,String id){fish.accept(Json.MAPPER.valueToTree(Map.of("type",type,"response_id",id)));}
    private void audio(String id,int length,int value){
        fish.accept(Json.MAPPER.valueToTree(Map.of("type","response.output_audio.delta","response_id",id,
                "delta",SyntheticDownlink.packet(length,i->value))));
    }
    private short[] write(){var y=fish.frame();meter.written(y.length);return y;}
    private PlayoutMeter.Snapshot end(){
        meter.seal(log.now()+20,"WINDOW",fish.busy());
        return meter.snapshot();
    }
    private static JsonNode stream(String type){return Json.MAPPER.valueToTree(Map.of("type",type,"id","x","pcm",TONE));}
    @Test void Q03_streamReplace(){
        var line=new SyntheticDownlink();
        var stream=new StreamReplies(line.log);
        stream.accept(stream("start"));
        for(int n=0;n<3;n++)stream.accept(stream("audio.delta"));
        stream.frame();line.written();
        stream.accept(stream("replace"));
        stream.accept(Json.parse("{\"type\":\"start\",\"id\":\"y\"}"));
        stream.accept(Json.MAPPER.valueToTree(Map.of("type","audio.delta","id","y","pcm",SyntheticDownlink.packet(480,i->-1500))));
        short[] next=new short[320];Arrays.fill(next,(short)-1500);
        assertArrayEquals(next,stream.frame());line.written();
        var s=line.stop();assertEquals(new PlayoutMeter.Balance(1280,640,640,0,0),s.total());
        assertEquals(PlayoutMeter.Removal.REPLACE,s.removals().getFirst().cause());
    }
    @Test void Q04_repeatedNotificationsAndCancelledDone(){
        send("response.created",OLD);audio(OLD,1440,1500);write();log.at(20);
        send("response.cancelled",OLD);send("output_audio_buffer.cleared",OLD);
        fish.accept(Json.parse("{\"type\":\"response.done\",\"response\":{\"id\":\"local-old\",\"status\":\"cancelled\"}}"));
        var s=end();assertEquals(1,s.removals().size());
        assertEquals(20,s.replies().getFirst().cancelMs());assertNull(s.replies().getFirst().endMs());
        assertEquals(new PlayoutMeter.Balance(960,320,640,0,0),s.total());
    }
    @Test void Q06_duplicateCancellationLeavesNewQueueIntact(){
        send("response.created",OLD);audio(OLD,960,1500);send("response.cancelled",OLD);
        send("response.created",NEXT);audio(NEXT,480,-1500);send("response.cancelled",OLD);
        short[] expected=new short[320];Arrays.fill(expected,(short)-1500);
        assertArrayEquals(expected,write());
        assertEquals(new PlayoutMeter.Balance(960,320,640,0,0),end().total());
    }
    @Test void G04_closedStreamRejectsLateAudio(){
        for(String type:new String[]{"cancel","done"}){
            var line=new SyntheticDownlink();
            var stream=new StreamReplies(line.log);
            stream.accept(stream("start"));stream.accept(stream(type));
            assertThrows(Problem.class,()->stream.accept(stream("audio.delta")));
            assertEquals(0,line.stop().total().enqueued());
        }
    }
    @Test void G05_filteredBeforeDecode(){
        send("response.created",OLD);send("response.cancelled",OLD);audio(OLD,480,1500);
        var s=end();assertEquals(1,s.filteredPackets());assertEquals(0,s.sourceSamples());
        assertEquals(0,s.total().cleared());assertEquals(0,s.total().enqueued());
        assertTrue(log.trace.snapshot().points().stream().anyMatch(p->p.event().equals("late")));
    }
    @Test void G06_lateAfterDoneIsUnassigned(){
        send("response.created",OLD);send("response.done",OLD);audio(OLD,480,1500);
        var s=end();assertEquals(320,s.total().pending());assertEquals(s.total(),s.unassigned());
        assertEquals(0,s.replies().getFirst().samples().enqueued());
        assertEquals(0,s.replies().getFirst().endMs());
    }
    @Test void G07_missingIdAndMissingStart(){
        audio("",480,1500);audio("unanchored",480,-1500);
        var s=end();assertEquals(320,s.unassigned().enqueued());assertEquals(640,s.total().enqueued());
        assertEquals(1,s.replies().size());assertNull(s.replies().getFirst().turn());
        assertNull(s.replies().getFirst().startMs());
    }
    @Test void G08_streamOrderRemainsStrict(){
        var line=new SyntheticDownlink();
        var stream=new StreamReplies(line.log);
        assertThrows(Problem.class,()->stream.accept(stream("audio.delta")));
        stream.accept(stream("start"));assertThrows(Problem.class,()->stream.accept(stream("start")));
        stream.accept(stream("audio.delta"));stream.accept(stream("cancel"));
        assertThrows(Problem.class,()->stream.accept(stream("cancel")));
        var s=line.stop();assertEquals(320,s.total().cleared());assertEquals(1,s.removals().size());
    }
    @Test void G09_transcriptAndSessionAreNotAnswerEnds(){
        send("response.created",OLD);send("response.audio_transcript.done",OLD);
        send("session.ended",OLD);
        var s=end();assertNull(s.replies().getFirst().endMs());assertTrue(s.busy());
    }
    @Test void G10_eachAliasCountsOneCompleteMessage(){
        send("response.created",OLD);
        for(String type:new String[]{"response.audio.delta","response.output_audio.delta"})
            fish.accept(Json.MAPPER.valueToTree(Map.of("type",type,"response_id",OLD,"delta",TONE)));
        var s=end();assertEquals(2,s.packets());assertEquals(640,s.total().enqueued());
    }
    @Test void G11_bufferClearCanRemoveSeveralOwners(){
        send("response.created",OLD);audio(OLD,240,1500);send("response.done",OLD);
        send("response.created",NEXT);audio(NEXT,240,-1500);send("output_audio_buffer.cleared",NEXT);
        var s=end();assertEquals(320,s.total().cleared());
        assertEquals(PlayoutMeter.Removal.BUFFER_CLEAR,s.removals().getFirst().cause());
        assertEquals(2,s.removals().getFirst().generation());
        for(var r:s.replies())assertEquals(160,r.samples().cleared());
    }
    @Test void G12_boundedGenerationAndRemovalHistory(){
        for(int i=1;i<=129;i++){
            String id="g"+i;send("response.created",id);audio(id,480,1500);send("response.cancelled",id);
        }
        var s=end();assertEquals(128,s.replies().size());assertEquals(320,s.unassigned().cleared());
        assertEquals(41280,s.total().cleared());assertEquals(64,s.removals().size());assertEquals(65,s.omittedRemovals());
        var next=new Timeline();next.trace.observe("direct");next.trace.measurePlayout(PlayoutMeter.Transport.FISH);
        next.at(0);next.trace.input(1);
        var other=new RealtimeReplies(next,new RealtimeEvidence(next));
        other.accept(Json.parse("{\"type\":\"response.created\",\"response_id\":\"g1\"}"));
        next.trace.playout().seal(0,"ERROR",true);
        var fresh=next.trace.playout().snapshot();
        assertEquals(1,fresh.replies().getFirst().generation());assertEquals(0,fresh.total().cleared());
    }
}
