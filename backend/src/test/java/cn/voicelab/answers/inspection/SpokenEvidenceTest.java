package cn.voicelab.answers.inspection;

import cn.voicelab.audio.AudioStore;
import cn.voicelab.common.Problem;
import cn.voicelab.control.Timeline.Event;
import cn.voicelab.evaluation.Observation;
import cn.voicelab.library.Sample;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static cn.voicelab.answers.inspection.SpokenText.*;

class SpokenEvidenceTest {
    static short[] pcm(int... edges){
        short[] data=new short[5000*16];
        for(int i=0;i<edges.length;i+=2)
            for(int j=edges[i]*16;j<edges[i+1]*16;j++)data[j]=(short)(j%64>=32?-2000:2000);
        return data;
    }
    static SpokenTrack.Scan analyze(short[] user,short[] response,String type,String answer,Event... events){
        var recorded=new Observation("REVIEW",null,null,null,5000,0,"",answer,"",List.of(events),List.of());
        String rule=type.equals("WAIT")?"{\"labelEvent\":{\"action\":\"WAIT\",\"requireReply\":true,\"resumeEnd\":2450}}":"";
        var spec=new Sample.Spec(List.of("clip"),"","",0,2600,"",rule);
        var input=new InspectionSource.Input("run","job","target","id","hash","SINGLE",type,"DONE","c","a",spec,recorded,true,"hash");
        return SpokenTrack.scan(input,new AudioStore.Pair(user,response));
    }
    private final Event begin=new Event(0,"input.clip","");
    private final SpokenTrack.Slice turn=new SpokenTrack.Slice(1,0,5000,700,1200,4000,710,null,true,false,false,false);
    @Test void separatesSpeechAndLabelBoundaryFromEarlierVoice(){
        var scan=analyze(pcm(0,600,1800,2600),pcm(1450,1650,2750,3800),"WAIT","ab",begin,
                new Event(2450,"label.uncertain",""),new Event(4990,"label.capture.LIMIT",""));
        var t=scan.turns().getFirst();
        assertEquals(2450,t.labelEndMs());assertEquals(2600,t.endMs());
        assertEquals(1440,t.voiceMs());assertEquals(3800,t.lastMs());
        assertTrue(t.uncertain()&&t.tailRisk()&&t.overlap());
        assertTrue(scan.quality().tailRisk());assertTrue(scan.quality().boundaryRisk());
        assertNull(locate(new Track("ab",List.of(new Word("ab",2800,2980))),"ab",t,pcm(2750,3800)));
    }
    @Test void bargeInCannotConvertPreviousAudioToNewAnswer(){
        var caller=pcm(0,600,2000,2700);var agent=pcm(900,2500,3280,3700);
        var cue=new Event(2000,"window.cue","");
        var x=analyze(caller,agent,"OPEN","",begin,cue);
        assertEquals(2,x.turns().size());assertNull(x.turns().getLast().voiceMs());assertTrue(x.turns().getLast().uncertain());
        var y=analyze(caller,agent,"OPEN","",begin,cue,new Event(3200,"play.start",""));
        assertEquals(3280,y.turns().getLast().voiceMs());
        assertTrue(y.quality().audioOnly());
    }
    @Test void noReplySilenceClicksAndClipping(){
        var a=pcm();a[4800]=31000;
        assertTrue(analyze(pcm(0,900),a,"OPEN","有文字",begin).quality().textOnly());
        assertFalse(analyze(pcm(0,900),a,"HOLD","",begin).turns().getFirst().needsAnswer());
        assertFalse(SpokenTrack.clipped(a));
        Arrays.fill(a,10,15,Short.MIN_VALUE);
        assertTrue(SpokenTrack.clipped(a));
        assertThrows(Problem.class,()->analyze(pcm(),pcm(),"OPEN",""));
    }
    @Test void anchorsMustBeUniqueAudibleScopedAndNotFillers(){
        var a=new Track("好的，一共八本",List.of(new Word("好的",1200,1400),new Word("一共",1700,1900),new Word("八本",2220,2500)));
        var audio=pcm(1200,1450,1600,2800);
        var c=suggest(new Track("有几本",List.of()),a,turn,audio);
        assertNotNull(c.key());assertEquals(2220,c.key().ms());assertEquals("八本",c.useful().quote());
        assertNull(locate(a,"好的",turn,audio));assertNull(locate(a,"九本",turn,audio));
        assertNull(locate(a,"八本",turn,pcm(1200,1800)));
        assertNull(locate(new Track("八本或八本",a.words()),"八本",turn,audio));
        assertNull(locate(new Track(a.text(),List.of()),"八本",turn,audio));
        assertNull(suggest(a,a,turn,audio).useful());
        for(String s:List.of("一点","四","2","我想一下","可以从这几个")){
            var candidate=new Track(s,List.of(new Word(s,1400,1820)));
            assertNull(suggest(new Track("是几本",List.of()),candidate,turn,audio).key(),s);
        }
    }
    @Test void cannotSubmitWithoutApprovalOrApproveAnotherKind(){
        var tasks=new InspectionTasks(null,null,null,null,null);
        var list=List.of("a".repeat(36));
        assertThrows(Problem.class,()->tasks.start(new InspectionTasks.Submit(new InspectionTasks.Selection(list,"JUDGE"),"old",false)));
        assertThrows(Problem.class,()->tasks.preview(new InspectionTasks.Selection(list,"AUTO")));
        assertThrows(Problem.class,()->InspectionSource.validate(List.of("a".repeat(36),"a".repeat(36)),16));
        assertThrows(Problem.class,()->InspectionSource.validate(List.of("a".repeat(36)),0));
        assertThrows(Problem.class,()->tasks.pause(List.of()));
    }
    @Test void credibleAssertionsAndTimesMustAgree(){
        var audio=pcm(1200,2000,4100,4750);
        var scores=new HashMap<String,String>();
        for(var k:InspectionEngine.FIELDS)scores.put(k,"YES");
        var good=new InspectionReviews.Decision("DIRECT",scores,1500,1650,"原文","回听",0,"MANUAL",9,"UNKNOWN");
        assertDoesNotThrow(()->InspectionReviews.validate(good,turn,audio));
        scores.put("subject","NO");
        assertThrows(Problem.class,()->InspectionReviews.validate(good,turn,audio));
        scores.put("subject","YES");
        for(var d:List.of(
                new InspectionReviews.Decision("DIRECT",scores,1500,1400,"","回听",0,"MANUAL",1,"COMPLETE"),
                new InspectionReviews.Decision("DIRECT",scores,900,null,"","回听",0,"MANUAL",1,"UNKNOWN"),
                new InspectionReviews.Decision("DIRECT",scores,3000,null,"","回听",0,"MANUAL",1,"COMPLETE"),
                new InspectionReviews.Decision("GENERAL",scores,1500,null,"","回听",0,"MANUAL",1,"UNKNOWN"),
                new InspectionReviews.Decision("CLARIFY",scores,1400,1550,"","回听",0,"MANUAL",1,"COMPLETE"),
                new InspectionReviews.Decision("DIRECT",scores,1500,null,"","回听",0,"MANUAL",1,"CUT"),
                new InspectionReviews.Decision("HOLD",scores,null,null,"","回听",0,"MANUAL",1,"UNKNOWN")))
            assertThrows(Problem.class,()->InspectionReviews.validate(d,turn,audio),d.outcome());
    }
    @Test void costRequiresCompleteUsageAndUsesSeparateCachePrices(){
        var raw=new InspectionEngine.Raw("x","DIRECT",Map.of(),"","","",1000,20,400,200,false);
        assertEquals(6160000,InspectionEngine.cost(raw));
        assertThrows(Problem.class,()->InspectionEngine.cost(new InspectionEngine.Raw("x","PARTIAL",Map.of(),"","","",210,20,150,180,false)));
        assertEquals(0,InspectionEngine.cost(new InspectionEngine.Raw("x","UNKNOWN",Map.of(),"","","",0,0,0,0,true)));
    }
}
