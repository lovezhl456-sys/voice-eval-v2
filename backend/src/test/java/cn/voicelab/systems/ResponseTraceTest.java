package cn.voicelab.systems;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Json;
import cn.voicelab.control.Timeline;
import cn.voicelab.control.TraceLog;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ResponseTraceTest {
    private static String audio(int frames,int value){
        short[] pcm=new short[frames*480];
        Arrays.fill(pcm,(short)value);
        return Base64.getEncoder().encodeToString(Audio.raw(pcm));
    }
    private static List<TraceLog.Point> events(TraceLog.Snapshot t,String name){
        return t.points().stream().filter(p->p.event().equals(name)).toList();
    }

    @Test void twoInputsThreeRepliesWithCancelledDraftAndLateAudio(){
        Timeline timeline=new Timeline();
        timeline.trace.observe("direct");
        var remote=new ResponseTrace(timeline.trace,"stream");
        var stream=new Downlink();
        timeline.at(0);timeline.trace.input(1);
        remote.start("private-reply");
        remote.text("private-reply","");
        timeline.at(40);remote.text("private-reply","private-fragment");
        remote.text("private-reply","second-fragment");
        timeline.at(80);stream.audio(audio(10,0),"private-reply",remote);
        stream.audio(audio(1,1500),"private-reply",remote);
        remote.done("private-reply");
        for(int at=80;at<=280;at+=20){
            timeline.at(at);
            assertEquals(at<280?0:1500,stream.frame(timeline)[0]);
        }
        timeline.at(500);timeline.trace.input(2);
        remote.start("private-draft");
        stream.audio(audio(1,850),"private-draft",remote);
        remote.cancel("private-draft");
        stream.clear();
        timeline.at(520);
        remote.start("private-real");
        timeline.at(560);
        // 与网关路径相同，取消后的旧包只作迟到记录，不入播放队列。
        remote.audio("private-draft");
        stream.audio(audio(1,1000),"private-real",remote);
        timeline.at(620);
        assertEquals(1000,stream.frame(timeline)[0]);
        var result=timeline.trace.snapshot();
        assertEquals(List.of(40),events(result,"first_delta").stream().map(TraceLog.Point::ms).toList());
        assertEquals(List.of(80,500,560),events(result,"first_chunk").stream().map(TraceLog.Point::ms).toList());
        var voice=events(result,"first_voice");
        assertEquals(List.of(280,620),voice.stream().map(TraceLog.Point::ms).toList());
        assertEquals(List.of(1,3),voice.stream().map(TraceLog.Point::generation).toList());
        assertEquals(List.of(1,2),voice.stream().map(TraceLog.Point::turn).toList());
        assertEquals(2,events(result,"cancel").getFirst().generation());
        assertEquals(2,events(result,"late").getFirst().generation());
        assertFalse(Json.write(result).contains("private-"));
        assertEquals(2,timeline.events().size(),"诊断独立于原评分事件");
    }

    @Test void setupHasNoMediaTimeAndTimingIsNotAFirstToken(){
        var timeline=new Timeline();
        timeline.trace.observe("direct");
        var gateway=new RealtimeEvidence(timeline);
        gateway.note(Json.parse("""
            {"type":"session.updated","session":{"startup_probe_ms":73,"instructions":"private-text"}}
            """));
        timeline.trace.elapsed("setup","ready","gateway",185000000);
        timeline.at(0);timeline.trace.input(1);
        timeline.at(840);
        gateway.note(Json.parse("""
            {"type":"input_audio_buffer.speech_stopped","audio_end_ms":640,"text":"private-text"}
            """));
        gateway.note(Json.parse("""
            {"type":"amphion.resume","action":"hold","quiet_ms":320,"reason":"private-text"}
            """));
        var data=timeline.trace.snapshot();
        assertNull(events(data,"probe").getFirst().ms());
        assertEquals(73,events(data,"probe").getFirst().valueMs());
        assertNull(events(data,"ready").getFirst().ms());
        assertEquals(185000L,events(data,"ready").getFirst().durationUs());
        assertEquals("input",events(data,"detected").getFirst().clock());
        assertEquals(640,events(data,"detected").getFirst().valueMs());
        assertEquals(840,events(data,"detected").getFirst().ms());
        assertEquals("reported",events(data,"hold").getFirst().status());
        assertTrue(events(data,"first_delta").isEmpty());
        assertFalse(Json.write(data).contains("private-text"));
    }

    @Test void noIdentifierNeverInheritsAnEarlierResponse(){
        var timeline=new Timeline();
        timeline.trace.observe("direct");
        var r=new ResponseTrace(timeline.trace,"gateway");
        timeline.at(20);timeline.trace.input(1);
        r.start("first");r.cancel("first");
        r.audio("");r.audio("orphan");
        var data=timeline.trace.snapshot();
        assertNull(events(data,"first_chunk").getFirst().generation());
        assertNull(events(data,"first_chunk").getFirst().turn());
        assertNull(events(data,"first_chunk").getLast().turn());
        assertNotEquals(events(data,"cancel").getFirst().generation(),events(data,"first_chunk").getLast().generation());
    }

    @Test void partialRecognitionAndGateOverflowAreExplicit(){
        var log=new Timeline();
        log.trace.observe("direct");log.at(0);log.trace.input(1);
        log.at(40);log.trace.recognition(false);
        log.at(60);log.trace.recognition(false);
        log.at(120);log.trace.recognition(true);
        log.at(160);log.trace.input(2);log.trace.recognition(false);
        var gateway=new RealtimeEvidence(log);
        var wait=Json.parse("{\"type\":\"fish.gate_wait\"}");
        for(int i=0;i<26;i++)gateway.note(wait);
        var data=log.trace.snapshot();
        assertEquals(List.of(40,160),events(data,"partial").stream().map(TraceLog.Point::ms).toList());
        assertEquals(120,events(data,"final").getFirst().ms());
        assertEquals(24,events(data,"wait").size());
        assertEquals(2,data.dropped());
        assertTrue(events(data,"first_delta").isEmpty());
    }

    @Test void lateAudioCannotCompleteAnEarlierSilentReply(){
        var log=new Timeline();
        log.trace.observe("direct");log.at(0);log.trace.input(1);
        var remote=new ResponseTrace(log.trace,"gateway");
        var down=new Downlink();
        remote.start("old");
        down.audio(audio(1,0),"old",remote);
        remote.done("old");
        assertEquals(0,down.frame(log)[0]);
        log.at(200);log.trace.input(2);
        down.audio(audio(1,300),"old",remote);
        assertEquals(300,down.frame(log)[0],"诊断不得替原协议丢包");
        log.trace.unassignedVoice(200);
        remote.start("new");
        down.audio(audio(1,900),"new",remote);
        log.at(220);assertEquals(900,down.frame(log)[0]);
        var result=log.trace.snapshot();
        assertEquals(1,events(result,"late").getFirst().turn());
        assertEquals(1,events(result,"late").getFirst().generation());
        var voices=events(result,"first_voice");
        assertEquals(2,voices.size());
        assertNull(voices.getFirst().turn());
        assertNull(voices.getFirst().generation());
        assertEquals(2,voices.getLast().generation());
    }

    @Test void anonymousStartsRestartDetectionWithoutInventingOwnership(){
        var log=new Timeline();
        log.trace.observe("direct");
        var remote=new ResponseTrace(log.trace,"gateway");
        for(int i=1;i<=2;i++){
            log.at(i*100);log.trace.input(i);
            remote.start("");remote.text("","x");remote.text("","y");
            remote.audio("");remote.audio("");remote.done("");
        }
        var result=log.trace.snapshot();
        for(String name:List.of("first_delta","first_chunk")){
            var points=events(result,name);
            assertEquals(List.of(100,200),points.stream().map(TraceLog.Point::ms).toList());
            assertTrue(points.stream().allMatch(p->p.turn()==null&&p.generation()==null));
        }
    }

    @Test void mixedFrameIsNotAnExactStartForEitherReply(){
        var log=new Timeline();
        log.trace.observe("direct");log.at(0);log.trace.input(1);
        var remote=new ResponseTrace(log.trace,"stream");
        var down=new Downlink();
        remote.start("one");
        short[] half=new short[240];Arrays.fill(half,(short)300);
        down.audio(Base64.getEncoder().encodeToString(Audio.raw(half)),"one",remote);
        remote.done("one");remote.start("two");
        down.audio(audio(2,400),"two",remote);
        short[] mixed=down.frame(log);
        assertEquals(300,mixed[159]);assertEquals(400,mixed[160]);
        log.trace.unassignedVoice(0);
        log.at(20);assertEquals(400,down.frame(log)[0]);
        var result=log.trace.snapshot();
        var voices=events(result,"first_voice");
        assertEquals(1,voices.size());
        assertNull(voices.getFirst().generation());
        assertEquals(0,voices.getFirst().ms());
        assertEquals(2,result.dropped());
    }
}
