package cn.voicelab.answers.inspection;

import cn.voicelab.audio.AudioStore;
import cn.voicelab.common.Problem;
import cn.voicelab.control.Timeline.Event;
import cn.voicelab.evaluation.Observation;
import cn.voicelab.library.Sample;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class InspectionSourceTest {
    static final class Tracks extends AudioStore {
        final short[] heard=new short[80];
        int decodes;
        Tracks(){super(null);}
        @Override public short[] clip(String key){decodes++;return new short[]{7,-9,14};}
        @Override public Pair verifiedPair(String a,String b){return new Pair(heard,new short[80]);}
    }
    private static InspectionSource.Input input(int offset){
        var events=List.of(new Event(1,"input.clip",""),new Event(offset,"input.clip",""));
        var result=new Observation("REVIEW",null,null,null,5,0,"","","",events,List.of());
        var spec=new Sample.Spec(List.of("same","same"),"","",0,5,"","");
        return new InspectionSource.Input("run","job","target","sample","fp","MULTI","MULTI","DONE",
                "customer","assistant",spec,result,true,"stamp");
    }
    @Test void reusesOnlyTheLastClipWithinOneReadButChecksEverySample(){
        var tracks=new Tracks();
        var source=new InspectionSource(null,tracks);
        var reader=new InspectionSource.ClipReader();
        var speech=input(3);
        for(int pos:new int[]{16,48}){
            tracks.heard[pos]=7;tracks.heard[pos+1]=-9;tracks.heard[pos+2]=14;
        }
        for(int i=0;i<2;i++)assertSame(tracks.heard,source.tracks(speech,reader).customer());
        assertEquals(1,tracks.decodes);
        for(int i=0;i<tracks.heard.length;i++){
            tracks.heard[i]++;
            assertThrows(Problem.class,()->source.tracks(speech,reader),"漏检样点 "+i);
            tracks.heard[i]--;
        }
        for(int offset:new int[]{-1,0,1,5,Integer.MAX_VALUE})
            assertThrows(Problem.class,()->source.tracks(input(offset),reader));
        source.tracks(speech);
        assertEquals(2,tracks.decodes);
    }
}
