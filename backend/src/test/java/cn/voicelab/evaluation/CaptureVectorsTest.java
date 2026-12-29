package cn.voicelab.evaluation;

import cn.voicelab.audio.Audio;
import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.common.Json;
import cn.voicelab.library.Sample;
import cn.voicelab.systems.SyntheticDownlink;
import java.util.Arrays;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

// 从固定注入坐标和独立样点常数核对，不调用生产计数生成预期。
class CaptureVectorsTest {
    private record Run(Observation result,short[] track,PlayoutMeter.Snapshot summary) {}
    private static Run run(int start,int last,int tail,boolean done,boolean active){
        var q=new SyntheticDownlink();
        String rule="""
                {"labelEvent":{"v":1,"action":"REPLY","start":800,"end":1000,"captureReply":true,"finishPending":true}}
                """;
        var sample=new Sample("x","合成","SINGLE","x",new Sample.Spec(List.of("x"),"","",0,2000,"pcm",rule),"USER",null);
        var m=new Measurements(sample,q.log);
        var track=new Audio.Track();
        short[] input=new short[320];Arrays.fill(input,(short)1500);
        for(int at=0;at<=21980;at+=20){
            q.log.at(at);
            if(at==1000)Arrays.fill(input,(short)0);
            if(at<2000)m.input(input,0,at);
            if(at==2000&&active)q.start("never-export-id");
            if(at>=start&&at<=last)q.send(at==last?tail:480,1500);
            if(at==last&&done)q.done();
            short[] y=q.take();
            m.output(y,at);track.append(y);q.written();
            if(at>=1980&&m.finishCapture(at,q::busy)){
                q.meter.seal(at+20,m.captureReason(),q.busy());
                var r=m.result(track.millis(),0,"");
                var json=Json.write(r);
                assertFalse(json.contains("never-export-id"));
                assertEquals(Json.parse(json),Json.parse(Json.write(Json.read(json,Observation.class))));
                return new Run(r,track.samples(),q.meter.snapshot());
            }
        }
        throw new AssertionError("上限未停止");
    }
    private static Run vector(int last,int tail,boolean done,int in,int written,int pending,String cause,boolean busy){
        var v=run(2000,last,tail,done,true);
        var s=v.summary();
        assertEquals(22000,s.endMs());assertEquals(352000,v.track().length);
        assertEquals(new PlayoutMeter.Balance(in,written,0,pending,0),s.total());
        assertEquals(in*3L/2,s.sourceSamples());assertEquals(352000-written,s.padding());
        assertEquals(busy,s.busy());assertEquals(cause,s.cause());
        assertEquals(done?Integer.valueOf(last):null,s.replies().getFirst().endMs());
        assertEquals(0,v.result().trace().dropped());assertEquals(1200,v.result().firstMs());
        assertEquals("TIMELY",v.result().verdict());
        assertEquals("label.capture."+cause,v.result().events().getLast().type());
        assertEquals(cause.equals("LIMIT")?1:0,v.result().trace().points().stream().filter(p->p.event().equals("truncated")).count());
        short[] expected=new short[352000];Arrays.fill(expected,32000,32000+written,(short)1500);
        assertArrayEquals(expected,v.track());
        return v;
    }
    @Test void ABCD_identicalTracksDoNotImplyIdenticalQueues(){
        var a=vector(21980,480,true,320000,320000,0,"LIMIT",false);
        var b=vector(21980,5280,true,323200,320000,3200,"LIMIT",true);
        var c=vector(21980,480,false,320000,320000,0,"LIMIT",true);
        var d=vector(20780,480,true,300800,300800,0,"SETTLED",false);
        assertArrayEquals(a.track(),b.track());assertArrayEquals(b.track(),c.track());
        assertEquals(332800,Arrays.mismatch(a.track(),d.track()));
    }
    @Test void T01_oneFrameShortOfQuiet(){
        var v=run(2000,20800,480,true,true);
        assertEquals("LIMIT",v.summary().cause());assertEquals(22000,v.summary().endMs());
        assertEquals(301120,v.summary().total().written());
    }
    @Test void T02_quietOneFrameEarlier(){
        var v=run(2000,20760,480,true,true);
        assertEquals("SETTLED",v.summary().cause());assertEquals(21980,v.summary().endMs());
        assertEquals(300480,v.summary().total().written());
    }
    @Test void T03_noVoiceAndIdle(){
        var v=run(2000,-1,0,false,false);
        assertEquals("SILENT",v.summary().cause());assertEquals(7520,v.summary().endMs());
        assertEquals("SILENT",v.result().verdict());assertNull(v.result().firstMs());
    }
    @Test void T04_activeButNoAudio(){
        var v=run(2000,-1,0,false,true);
        assertEquals("LIMIT",v.summary().cause());assertTrue(v.summary().busy());
        assertEquals(0,v.summary().total().pending());assertNull(v.summary().replies().getFirst().endMs());
        assertEquals("SILENT",v.result().verdict());
    }
    @Test void T05_afterWindowCannotImproveVerdict(){
        var v=run(7540,7540,480,true,true);
        assertEquals("SETTLED",v.summary().cause());assertEquals(8760,v.summary().endMs());
        assertEquals("SILENT",v.result().verdict());assertNull(v.result().firstMs());
    }
}
