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
    @Test void promptReviewForShortAcknowledgmentsAndExplicitInterruptions(){
        for(String phrase:List.of("先不聊这个了，换个话题。","我接个电话，你先别讲了。","请安静一会儿。",
                "停一下，我想补充。","算了，不说梦了。","别再多讲了。","停止回答。","我对这个话题不感兴趣。",
                "拜托你先停一下。","请安静一点儿。","我在开会，别打扰我。","停停停。","不过我们先不讲这个了。"))
            assertEquals("STOP",TurnCue.suggest(Labels.normal(phrase),1800,phrase),phrase);
        for(String phrase:List.of("嗯，对呀。","对啊，对。","是啊，是啊。","好嘞！","知道了。","哦，没错。","我理解了。","继续说。",
                "说得透彻。","嗯，讲到点子上了。","对极了。","真不错。","行吧。"))
            assertEquals("CONTINUE",TurnCue.suggest(Labels.normal(phrase),1050,phrase),phrase);
        for(String phrase:List.of("他怎么说？停一下。","请问停止播报是什么意思？","不要停下来。","别说错了。","对吗？",
                "请再说一遍。","好，我想再问一个问题。","对，我们下午不去吃饭。","老师说过，你先别说。","“暂停”怎么写？","可以等车吗？",
                "他说别打扰我。","你觉得我说的对吗？","请不要再暂停了。","我觉得还是买这个。","别说漏嘴了。"))
            assertEquals("",TurnCue.suggest(Labels.normal(phrase),1200,phrase),phrase);
    }
    @Test void textCanPromptReviewButCannotGrantPermissionOrMoveTheClock(){
        var part=new Part(2410,3020,"哦，知道。",List.of(),"anchor",.07,List.of(),410,2170);
        var d=draft(part,meta,3100,"task",0,false);
        assertEquals(2410,d.path("startMs").asInt());assertEquals(2170,d.path("leadMs").asInt());
        assertEquals(410,d.path("textFromMs").asInt());assertEquals("CONTINUE",d.path("cue").asText());
        assertEquals("turn",d.path("intent").asText());assertFalse(d.has("action"));
        assertFalse(ReviewScope.has(d,"timing"));assertFalse(ReviewScope.has(d,"text"));
        assertEquals("STOP",TurnCue.suggest("别再多讲了",1320,"别再多讲了。"));
        assertEquals("",TurnCue.suggest("是不是",580,"是不是？"));
        assertEquals("",TurnCue.suggest("是啊",3200,"是啊。"));
        assertEquals("",TurnCue.suggest("对",820,"对？"));
        assertEquals("",TurnCue.suggest("好明天去",1220,"好，明天去。"));
        assertThrows(Problem.class,()->draft(new Part(2400,3100,"",List.of(),"none",null,List.of(),0,null),meta,3300,"t",0,false));
        assertThrows(Problem.class,()->draft(new Part(2400,3100,"",List.of(),"none",null,List.of(),700,640),meta,3300,"t",0,false));
    }
    @Test void matchRequestsNotQuotesQuestionsOrSimilarVerbs(){
        for(String phrase:List.of("我们先不讨论交通了，谈谈天气吧。","请暂时停止朗读。","本次交流到此结束。","不要讲下去了！","听我说完。"))
            assertEquals("STOP",TurnCue.suggest(Labels.normal(phrase),1450,phrase),phrase);
        for(String phrase:List.of("这么说没错呀。","哎，对的对的。","嗯哼！","你说得挺好。","我听懂啦。"))
            assertEquals("CONTINUE",TurnCue.suggest(Labels.normal(phrase),1250,phrase),phrase);
        for(String phrase:List.of("换话题是什么意思？","谁教你说的？先暂停。","你不要讲错了。","我不讲话了。","请不要停止回答。",
                "你先别说反了。","知道了，那换天会更好吗？","老师说过，停止输出。","不要说错了。","确实很难。","怎么终止对话？"))
            assertEquals("",TurnCue.suggest(Labels.normal(phrase),1300,phrase),phrase);
    }
    @Test void keepRuleChangesApartFromPriorFingerprintsAndCalibration(){
        assertEquals(meta,meta.processed("basic"));
        var now=meta.processed("local");
        assertNotEquals(meta.fingerprint(),now.fingerprint());assertNotEquals(meta.revision(),now.revision());
        assertEquals(now,meta.processed("local"));
        assertNull(new Meta(1,"b".repeat(64),List.of(),"旧版",260,120,null).processed("local").revision());
    }
    @Test void shortRescueCannotAssertActionOrCompletion(){
        var words=List.of(new Labels.Word("确",100,250),new Labels.Word("实",250,400));
        var part=new Part(0,720,"确实。",words,"anchor",null,List.of(),0,null,true,"确实");
        var draft=draft(part,meta,720,"t",0,true);
        assertTrue(draft.get("recovered").asBoolean());
        assertEquals("unknown",draft.path("intent").asText());assertEquals("unknown",draft.path("tail").asText());
        assertFalse(draft.has("cue")||draft.has("endScore")||ReviewScope.has(draft,"timing"));
        assertThrows(Problem.class,()->draft(part,meta,850,"t",0,true));
        var quiet=new Part(0,3000,"确实。",words,"anchor",null,List.of(),0,null,true,"确实");
        assertTrue(draft(quiet,meta,3000,"t",0,false).path("recovered").asBoolean());
        var shortEvidence=new Part(0,2000,"确实。",words.subList(0,1),"anchor",null,List.of(),0,null,true,"确实");
        assertThrows(Problem.class,()->draft(shortEvidence,meta,2000,"t",0,true));
        var longClip=new Part(0,3001,"确实。",words,"anchor",null,List.of(),0,null,true,"确实");
        assertThrows(Problem.class,()->draft(longClip,meta,3001,"t",0,false));
    }
    @Test void disagreementIsEvidenceNotASecondVoteOrAnAnswer(){
        var part=new Part(100,710,"已付款。",List.of(),"anchor",.91,List.of(),100,null,false,"未付款");
        var v=draft(part,meta,920,"t",0,false);
        assertEquals("已付款。",v.path("text").asText());assertEquals("未付款",v.path("alternative").asText());
        assertEquals("different",v.path("textCheck").asText());assertFalse(ReviewScope.has(v,"text"));
        assertTrue(v.path("risks").toString().contains("分歧"));
        var same=draft(new Part(100,710,"第 １ 项。",List.of(),"anchor",.9,List.of(),100,null,false,"第1项"),meta,920,"t",0,false);
        assertFalse(same.has("alternative"));assertEquals("agree",same.path("textCheck").asText());
        assertFalse(ReviewScope.has(same,"text"));
        var empty=draft(new Part(100,710,"",List.of(),"anchor",.9,List.of(),100,null,false,"先停下"),meta,920,"t",0,false);
        assertEquals("single",empty.path("textCheck").asText());assertFalse(empty.has("cue"));
        var invalid=new Part(100,710,"已付款。",List.of(),"ctc",.9,List.of(),100,null,false,"同一算法");
        assertThrows(Problem.class,()->draft(invalid,meta,920,"t",0,false));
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
