package cn.voicelab.labeling;

import cn.voicelab.common.Json;
import com.fasterxml.jackson.databind.node.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class TurnGuideTest {
    @Test void firstQuestionOrdersWithoutRelabeling(){
        var items=list(segment(0,480,"先问",.2),segment(2900,3600,"再问",.8));
        var late=new TurnGuide.Option(1,"STOP","LATER",2900,3600,null,2900,3600,null,"","","",.8,100,false);
        var gap=new TurnGuide.Option(0,"WAIT","GAP",0,480,2900,0,480,2900,"","","",.2,0,false);
        var start=new TurnGuide.Option(0,"","ENDING",0,480,null,0,480,null,"","","",.2,0,false);
        var base=List.of(late,gap,start);
        assertEquals(List.of(start,gap,late),TurnGuide.order(items,base,"FIRST"));
        assertSame(base,TurnGuide.order(items,base,"INTERACTION"));
        assertSame(base,TurnGuide.order(items,base,null));
        assertThrows(cn.voicelab.common.Problem.class,()->TurnGuide.order(items,base,"UNKNOWN"));
        ((ObjectNode)items.get(1)).put("startMs",2100);
        assertEquals(base,TurnGuide.order(items,base,"FIRST"));
    }
    private static ObjectNode segment(int a,int b,String text,double score){
        var x=Json.MAPPER.createObjectNode().put("machine",true).put("status","pending")
                .put("startMs",a).put("endMs",b).put("text",text).put("endScore",score);
        x.putArray("pauses");return x;
    }
    private static ArrayNode list(ObjectNode... x){
        return Json.MAPPER.createArrayNode().addAll(Arrays.asList(x));
    }
    private static List<TurnGuide.Option> find(ObjectNode... x){
        return TurnGuide.find(list(x),new SignalEdges(new short[16000*10]));
    }
    @Test void distinguishBriefBreathsFromQuestionsContinuedAfterAHesitation(){
        var one=segment(100,1700,"下班之后。",.05);
        var two=segment(2030,3120,"我就回家了。",.98);
        var gap=one.withArray("pauses").addObject().put("start",1700).put("end",2030).put("score",.05);
        var picks=find(one,two);
        assertEquals("REPLY",picks.getFirst().action());
        assertEquals(1,picks.getFirst().index());
        assertEquals(1700,one.path("endMs").asInt());
        assertTrue(picks.stream().anyMatch(x->x.kind().equals("GAP")&&x.action().isBlank()));
        one.put("text","签约时要带。");
        two.put("text","哪些材料？").put("startMs",2250);
        gap.put("end",2250);
        assertEquals("WAIT",find(one,two).getFirst().action());
        two.put("text","接下来。");
        assertTrue(find(one,two).stream().allMatch(x->x.action().isBlank()));
    }
    @Test void prioritizeAnUnfinishedQuestionOnlyWhenItsObjectFollows(){
        var left=segment(100,1100,"如何评价？",.98);
        var right=segment(1510,4100,"今年新推出的图书借阅服务。",.98);
        var gap=left.withArray("pauses").addObject().put("start",1100).put("end",1510);
        assertEquals("WAIT",find(left,right).getFirst().action());
        right.put("text","你觉得应该什么时候去？");
        assertFalse(find(left,right).stream().anyMatch(x->x.action().equals("WAIT")));
        gap.put("end",1400);right.put("startMs",1400).put("text","第一季度的服务表现。");
        assertFalse(find(left,right).stream().anyMatch(x->x.action().equals("WAIT")));
        assertEquals("",find(segment(100,2700,"我想请问你们还有没有其他？",.98)).getFirst().action());
    }
    @Test void requireContextForShortRequestsAndCheckTheOtherTrack(){
        var previous=segment(80,1250,"今天几点开门？",.98);
        var voice=segment(4400,5450,"请让我先讲完。",.61);
        for(String s:List.of("让我先说。","请让我讲完再回答。","你能不能别插嘴？","别再继续解释了。","行了，别再继续了。","别说这个啦，我换个话题。")){
            voice.put("text",s);
            assertEquals("",find(voice).getFirst().action(),s);
            assertEquals("STOP",find(previous,voice).getFirst().action(),s);
        }
        for(String s:List.of("果真如此。","讲得真好。","嗯呢。","有同感。","是是。")){
            voice.put("text",s);
            assertEquals("",find(voice).getFirst().action(),s);
            assertEquals("CONTINUE",find(previous,voice).getFirst().action(),s);
        }
        for(String s:List.of("他让我说完。","我不想让你停止发言。","不要暂停。","是不是应该继续讲？","“让我先说”怎么翻译？",
                "请不要停一停。","你能不能别说错了？","哦，对了。","就是……","讲得对吗？","可以理解为同意吗？","当然，我还想知道什么时间开始？")){
            voice.put("text",s);
            assertEquals("",find(previous,voice).getFirst().action(),s);
        }
        voice.put("overlapMs",0);
        for(String s:List.of("先别说了。","请让我先说。","对啊。","果真如此。"))
            assertEquals("",find(previous,voice.put("text",s)).getFirst().action(),s);
        voice.put("text","请让我先说。").put("overlapMs",200);
        assertEquals("STOP",find(voice).getFirst().action());
    }
    @Test void rejectAnOpenClauseEvenWithAnOverconfidentEndpoint(){
        for(String s:List.of("今年我们不仅要提高。","请问大家对这次活动有什么？",
                "请大家放心，这其实是一种。","他提到的那份报告主要是关于。","他还说过“稍等一下”。"))
            assertFalse(TurnCue.canProposeReply(s,2400,.998),s);
        assertTrue(TurnCue.canProposeReply("几点上班？我能预约吗？",2500,.98));
        assertTrue(TurnCue.canProposeReply("您还在吗？今天营业吗？",1900,.94));
        assertTrue(TurnCue.canProposeReply("明天开门吗？",980,.94));
        assertFalse(TurnCue.canProposeReply("真的吗？",940,.98));
        assertFalse(TurnCue.canProposeReply("今天营业吗？",850,.69));
        assertFalse(TurnCue.canProposeReply("嗯，好的。",1100,.99));
    }
    @Test void requireContextInsteadOfInferringPlaybackFromDuration(){
        var single=segment(700,1350,"嗯，是呀。",.99);
        assertEquals("",find(single).getFirst().action());
        assertEquals("CONTINUE",find(single).getFirst().cue());
        var first=segment(80,1300,"哪里能买到？",.97);
        var later=segment(4400,4900,"嗯，是呀。",.43);
        var pair=find(first,later);
        assertEquals(1,pair.getFirst().index());
        assertEquals("CONTINUE",pair.getFirst().action());
        assertEquals("",find(first,later.put("text","谁在敲门？")).getFirst().action());
        assertEquals("LATER",find(first,later).getFirst().kind());
        assertEquals("OVERLAP",find(later.put("overlapMs",150)).getFirst().kind());
        assertEquals("STOP",find(later.put("text","先别讲了。")).getFirst().action());
        assertTrue(find(later.put("machine",false)).isEmpty());
    }
    @Test void separateInnerPauseAndPreserveBothKindsOfEndpoint(){
        var first=segment(80,1300,"我想请教",.01);
        var second=segment(2300,4500,"你对这个想法有什么建议？",.97);
        assertEquals("REPLY",find(second).getFirst().action());
        assertEquals("",find(first).getFirst().action());
        first.withArray("pauses").addObject().put("start",1300).put("end",2300).put("score",.01);
        var pair=find(first,second);
        assertEquals("WAIT",pair.getFirst().action());assertFalse(pair.getFirst().separate());
        assertEquals(2300,pair.getFirst().untilMs());
        assertTrue(find(first.put("endMs",4500)).getFirst().separate());
        assertEquals(1300,find(first).getFirst().endMs());
    }
    @Test void keepLongGapsAccessibleWithoutLabelingUncertainSpeech(){
        var first=segment(80,1250,"如何让绿植适应",.04);
        var last=segment(4200,6500,"低温环境？",.99);
        first.withArray("pauses").addObject().put("start",1250).put("end",4200);
        var pair=find(first,last);
        assertTrue(pair.stream().allMatch(x->x.action().isEmpty()));
        assertTrue(pair.stream().anyMatch(x->x.kind().equals("GAP")&&x.untilMs()==4200));
        var third=segment(9200,9800,"嗯，对。",.83);
        assertEquals("MULTIPLE",find(first,last,third).getFirst().kind());
        assertFalse(TurnCue.canProposeReply("那件衣服挂在店里已经。",2400,.97));
        assertFalse(TurnCue.canProposeReply("嗯，好啊。",1300,.99));
        assertTrue(TurnCue.canProposeReply("请问下周一几点营业？",2300,.96));
    }
    @Test void retainClicksAndDcOffsetOutsideTheProposedSpan(){
        var pcm=new short[16000*3];
        Arrays.fill(pcm,(short)260);
        for(int i=800*16;i<1460*16;i++)pcm[i]=(short)(260+(i%2==0?830:-830));
        pcm[540*16]=32767;pcm[1600*16]=31000;
        var edge=new SignalEdges(pcm);
        assertEquals(800,edge.start(1000,-1,1500));
        assertEquals(1460,edge.end(1500,800,-1));
        assertTrue(edge.start(1000,900,1500)>=950);
        var data=list(segment(1000,1500,"可有收获？",.83));
        var orig=data.deepCopy();
        var s=TurnGuide.find(data,edge).getFirst();
        assertEquals(800,s.startMs());assertEquals(1000,s.originalStart());assertEquals(orig,data);
    }
    @Test void keepAudibleLeadAndRoomForAQuietEndingBeforeThePause(){
        var pcm=new short[16000*4];
        for(int i=1200*16;i<1590*16;i++)pcm[i]=(short)(i%2==0?800:-800);
        var first=segment(1180,1700,"好像有",.03).put("leadMs",60);
        first.withArray("pauses").addObject().put("start",1700).put("end",2500).put("score",.03);
        var pick=TurnGuide.find(list(first,segment(2500,3400,"新的想法",.93)),new SignalEdges(pcm)).getFirst();
        assertEquals("WAIT",pick.action());assertEquals(60,pick.startMs());assertEquals(1640,pick.endMs());
    }
    @Test void laterUnmarkedSoundNeedsItsOwnDecisionAndDoesNotReusePriorText(){
        var x=segment(0,1500,"下周二上午还营业吗？",.99);
        short[] pcm=new short[16000*7];
        Arrays.fill(pcm,(short)310);
        pcm[3800*16]=30000;
        assertNull(new SignalEdges(pcm).unmarked(1500,-1));
        for(int i=4000*16;i<4700*16;i++)pcm[i]=(short)(1200*Math.sin(2*Math.PI*480*i/16000));
        assertNull(new SignalEdges(pcm).unmarked(1500,-1));
        for(int i=4000*16;i<4700*16;i++)pcm[i]=(short)(pcm[i]*(1+.85*Math.sin(i/640.0)));
        var choices=TurnGuide.find(list(x),new SignalEdges(pcm));
        var first=choices.getFirst();
        assertEquals("UNMARKED",first.kind());assertTrue(first.separate());
        assertTrue(first.text().isEmpty());assertTrue(first.startMs()>3500&&first.endMs()<5000);
        assertTrue(choices.stream().allMatch(o->o.action().isBlank()));
        var last=segment(3960,4810,"嗯，知道。",.96);
        assertEquals("CONTINUE",TurnGuide.find(list(x,last),new SignalEdges(pcm)).getFirst().action());
        assertNull(new SignalEdges(pcm).unmarked(1500,3960));
    }
}
