package cn.voicelab.reports;

import cn.voicelab.reports.BatchSource.Entry;
import cn.voicelab.reports.BatchSource.Line;
import cn.voicelab.reports.TrendCatalog.Point;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class TrendTest {
    static Entry row(String id,Boolean hit,Integer... waits){
        return new Entry(id,"s","题","组","MULTI",id,1,"DONE",hit==null?"TIMELY":hit?"PASS":"WRONG",
                hit,hit,Arrays.asList(waits),null,0,500,false,false,0,null,null,Map.of(),"同一输入",ReviewEvidence.NONE);
    }
    @Test void intersectionUsesOriginalTurnNumbersAndRawWaits(){
        var a=Map.of("x",row("x",true,100,300,900),"y",row("y",true,200));
        var b=Map.of("x",row("x",false,200,-80,1000),"y",row("y",true,300));
        var c=Map.of("x",row("x",true,300,900,1100),"y",row("y",null,(Integer)null));
        var keys=a.keySet();
        var common=TrendMetrics.common(List.of(a,b,c),keys);
        assertEquals(Set.of("x"),common.texts());
        assertEquals(Set.of(new TrendMetrics.Turn("x",0),new TrendMetrics.Turn("x",2)),common.turns());
        var d=TrendMetrics.delta(a,b,keys);
        assertEquals(3,d.turns());assertEquals(2,d.texts());assertEquals(100,d.p95Delta());
        assertEquals(-1,d.hitDelta());assertEquals(1,d.regressed());
        var m=TrendMetrics.summarize(a,keys,common,false);
        assertEquals(500,m.get("p50"));assertEquals(860,m.get("p95"));
        assertEquals(1,m.get("inputs"));assertEquals(1L,m.get("passed"));
        assertEquals(0L,TrendMetrics.summarize(b,keys,common,false).get("passed"));
        assertEquals(1,TrendMetrics.summarize(b,keys,common,false).get("early"));
        assertNull(m.get("cost"));
    }
    @Test void missingEntriesNeverCountAsAvailableInputs(){
        var a=Map.of("present",row("x",true,12));
        var keys=List.of("present","absent");
        var result=TrendMetrics.summarize(a,keys,TrendMetrics.common(List.of(a),keys),false);
        assertEquals(1L,result.get("sampleCount"));
        assertEquals(1,result.get("inputs"));
        assertEquals(1,result.get("missing"));
        assertEquals(1,result.get("behaviorUnknown"));
        assertEquals(1,result.get("behaviorScored"));
        assertEquals(0L,result.get("cancelled"));
    }
    @Test void matrixNeverInfersRepairsAcrossGaps(){
        var yes=row("1",true,30);var no=row("2",false,40);var unknown=row("3",null,40);
        var cells=TrendMatrix.row(Arrays.asList(yes,no,no,yes,no,unknown,yes,no,null,yes,no),yes).cells();
        assertEquals(List.of("达标","首次退步","持续失败","已修复","修复后复发","待核","达标","首次退步","缺测","达标","首次退步"),
                cells.stream().map(TrendMatrix.Cell::state).toList());
        assertEquals("待核",cells.get(5).change());
        assertEquals("退步",cells.get(7).change());
    }
    private Entry stop(String mode,String verdict,Integer ms,boolean reused,Double cost){
        return new Entry("run","s","题","组",mode,"fp",1,"DONE",verdict,null,true,List.of(30),ms,0,500,
                reused,false,0,null,cost,Map.of(),"input",ReviewEvidence.NONE);
    }
    @Test void validOverlapsAndReportedSpendOnly(){
        var a=Map.of("1",stop("BARGE","TIMELY",800,true,9d),"2",stop("BARGE","MISSED",801,false,null),
          "3",stop("BARGE","NO_OVERLAP",null,false,.02),"4",stop("BACKCHANNEL","MISSTOP",250,false,.0),
          "5",stop("BACKCHANNEL","PASS",50,false,null),"6",stop("HOLD","PASS",null,false,null));
        var result=TrendMetrics.summarize(a,a.keySet(),TrendMetrics.common(List.of(a),a.keySet()),false);
        assertEquals(2,result.get("barge"));assertEquals(1,result.get("stops"));
        assertEquals(2,result.get("feedback"));assertEquals(1,result.get("mistakes"));
        assertEquals(1,result.get("noOverlap"));assertEquals(1,result.get("holds"));
        assertEquals(2,result.get("charged"));assertEquals(5,result.get("billable"));assertEquals(.02,result.get("cost"));
    }
    private Point point(String line,String group,String status,String time){
        return new Point(new Line(line,"A"),"任务","系统 · V1","same","FIXED","DIRECT",status,time,
                "9","route",group,group,1,"","",0,null,null,false,false,Comparisons.validated(null),0,"","");
    }
    @Test void changingSamplesNeverDropsOneEvenForSameTarget(){
        var a=point("first","a","COMPLETED","01");
        var b=point("second","b","COMPLETED","02");
        var c=point("third","b","INTERRUPTED","03");
        var skipped=new ArrayList<TrendAnalysis.Skip>();
        assertEquals(List.of(a,b),TrendAnalysis.latest(List.of(a,b,c),skipped));
        assertEquals(c,skipped.get(0).point());
        assertTrue(skipped.get(0).reason().contains("更晚"));
    }
}
