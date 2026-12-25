package cn.voicelab.evaluation;

import java.util.*;
import org.junit.jupiter.api.Test;
import cn.voicelab.control.Timeline;
import cn.voicelab.common.TranscriptScore;
import cn.voicelab.library.Sample;
import static org.junit.jupiter.api.Assertions.*;

class TranscriptScoreTest {
    @Test void digitNotationExplainsButDoesNotChangeTheScore(){
        assertEquals(1,TranscriptScore.compare("PS5","PS五").edits());
        assertTrue(TranscriptScore.digitNotation("ＰＳ５，三零二","ps五302"));
        assertFalse(TranscriptScore.digitNotation("PS5","PS５"));
        assertFalse(TranscriptScore.digitNotation("三十","30"));
        assertFalse(TranscriptScore.digitNotation("十五","25"));
        assertFalse(TranscriptScore.digitNotation("三点可以","3点不可以"));
        assertFalse(TranscriptScore.digitNotation("不可以","可以"));
        assertFalse(TranscriptScore.digitNotation("5",null));
    }
    @Test void doNotScoreAnEmptyTranscript(){
        assertNull(TranscriptScore.compare("你好",""));
        assertNull(TranscriptScore.compare("。","你好"));
        assertEquals(0,TranscriptScore.compare("订单 １２３","订单123。").edits());
        assertEquals(1,TranscriptScore.compare("不可以","可以").edits());
        assertEquals(1,TranscriptScore.compare("123","124").edits());
        assertEquals(2,TranscriptScore.compare("a","aaa").edits());
        assertEquals(1,TranscriptScore.compare("𠮷","吉").length());
    }
    @Test void answerTextIsNeverTreatedAsTheFinalAsr(){
        var events=new Timeline();
        var spec=new Sample.Spec(List.of("hash"),"","",0,1100,"pcm",
            "{\"labelEvent\":{\"v\":1,\"action\":\"ASR\",\"start\":0,\"end\":1100,\"reference\":\"不可以\"}}");
        var m=new Measurements(new Sample("s","识别","SINGLE","h",spec,"USER",null),events);
        events.add("answer","不可以");
        assertEquals("REVIEW",m.result(m.observationEnd(),0,"").verdict());
        events.add("asr.final","可以");
        var err=m.result(m.observationEnd(),0,"");
        assertEquals("WRONG",err.verdict());assertFalse(err.matched());
        assertTrue(err.events().stream().anyMatch(t->t.text().contains("33.3%")));
        assertNull(err.firstMs());assertTrue(err.turns().isEmpty());
    }
}
