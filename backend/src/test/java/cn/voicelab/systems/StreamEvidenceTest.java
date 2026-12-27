package cn.voicelab.systems;
import cn.voicelab.common.Json;
import cn.voicelab.control.TraceLog;
import java.math.BigDecimal;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class StreamEvidenceTest {
    private Target route(int port){
        return new Target("id","test","test","STREAM",new Target.Config("","tcp://127.0.0.1:"+port,
                "","agent","","",0,0,0,0,BigDecimal.ONE),true);
    }
    @Test void onlyKnownNamesFromTheCorrectRouteAndNoBody(){
        for(int port: List.of(21675,21676,21570)){
            var trace=new TraceLog();
            trace.observe("direct");
            var evidence=new StreamEvidence(trace,route(port));
            for(String name:List.of("turn_end","delegate_limit","private")){
                var e=Json.MAPPER.createObjectNode().put("name",name).put("at_ms",1360)
                        .put("owner","private").put("text","private");
                evidence.accept(e);
            }
            var result=trace.snapshot();
            assertFalse(Json.write(result).contains("private"));
            assertEquals(port==21570?0:1,result.points().size());
            if(port!=21570){
                var p=result.points().getFirst();
                assertEquals(port==21675?"turn_end":"delegate_limit",p.event());
                assertEquals("reported",p.status());
                assertEquals(1360,p.valueMs());
                assertNull(p.ms());
            }
        }
    }
    @Test void keepsCapacityForRealPlayback(){
        var trace=new TraceLog();
        trace.observe("direct");
        var e=new StreamEvidence(trace,route(21675));
        var p=Json.MAPPER.createObjectNode().put("name","draft");
        e.accept(p);
        e.accept(p.put("at_ms",-120));
        e.accept(p.put("at_ms","321"));
        for(int i=0;i<170;i++)e.accept(p.put("at_ms",i));
        trace.media(null,"playback","first_voice","recorder");
        var result=trace.snapshot();
        assertEquals(161,result.points().size());
        assertEquals(13,result.dropped());
        assertEquals("first_voice",result.points().getLast().event());
    }
}
