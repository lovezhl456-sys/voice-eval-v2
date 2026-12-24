package cn.voicelab.evaluation;

import cn.voicelab.common.Json;
import cn.voicelab.control.Timeline;
import cn.voicelab.library.Sample;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class MeasurementsTest {
    private static final short[] VOICE=new short[320];
    static { Arrays.fill(VOICE,(short)700); }

    private Sample sample(String mode,String metadata){
        var spec=new Sample.Spec(List.of("clip"),"测试","",0,800,"pcm",metadata);
        return new Sample("test","测试",mode,"hash",spec,"BENCH",1);
    }

    @Test void noTextIsNotAnAnswerAndAnEarlyTurnRemainsEarly(){
        var log=new Timeline();
        var m=new Measurements(sample("SINGLE","{\"eot\":0.85}"),log);
        m.input(VOICE,0,200);
        m.output(VOICE,620);
        var r=m.result(1500,0,"");
        assertEquals(-230,r.firstMs());
        assertEquals("EARLY",r.verdict());
        assertNull(r.matched());
    }

    @Test void onlyWaitDoesNotContributeALatency(){
        var m=new Measurements(sample("HOLD","{}"),new Timeline());
        m.input(VOICE,0,100);
        var waiting=m.result(3400,0,"");
        assertEquals("PASS",waiting.verdict());assertNull(waiting.firstMs());
        m.output(VOICE,1100);
        assertEquals("EARLY",m.result(3400,0,"").verdict());
    }

    @Test void judgeLastReplyUsingOriginalRule(){
        var sample=sample("SINGLE","{}");
        var rule=Json.parse("{\"rule\":{\"type\":\"field\",\"field\":\"codes\",\"answer\":\"A102\"}}");
        assertEquals(true,AnswerRule.check(sample,rule,"A one oh two"));
        assertEquals(false,AnswerRule.check(sample,rule,"A one oh two three"));
        assertNull(AnswerRule.check(sample,rule,""));
    }
}
