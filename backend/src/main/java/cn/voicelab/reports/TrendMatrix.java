package cn.voicelab.reports;

import cn.voicelab.reports.BatchSource.Entry;
import java.util.*;

final class TrendMatrix {
    private TrendMatrix() {}
    record Cell(String id,String sample,String state,String change,String verdict,String status,Boolean hit,
                List<Integer> waits,boolean review,boolean severe,boolean reused) {}
    record Row(String title,String suite,String mode,int round,List<Cell> cells) {}

    static Row row(List<Entry> entries,Entry fixed){
        var base=entries.stream().filter(Objects::nonNull).findFirst().orElseThrow();
        List<Cell> cells=new ArrayList<>();
        Boolean first=TrendMetrics.score(fixed);
        Boolean previous=null;
        boolean repaired=false;
        for(Entry entry:entries){
            Boolean score=TrendMetrics.score(entry);
            String status=entry==null?"MISSING":entry.status();
            String state;
            if(status.equals("FAILED"))state="执行失败";
            else if(!status.equals("DONE"))state="缺测";
            else if(score==null)state="待核";
            else if(previous==null)state=score?"达标":"未达标";
            else if(!previous&&score){state="已修复";repaired=true;}
            else if(previous&&!score)state=repaired?"修复后复发":"首次退步";
            else state=score?"保持达标":"持续失败";
            // 中间断档后，不推断缺失期间已发生过修复或退步。
            if(score==null)repaired=false;
            previous=score;
            String relative=score==null||first==null?"待核":first.equals(score)?"保持":score?"修复":"退步";
            cells.add(entry==null?new Cell("","",state,relative,"",status,null,List.of(),false,false,false):
                new Cell(entry.id(),entry.sample(),state,relative,entry.verdict(),status,entry.hit(),entry.waits(),
                        entry.needsReview(),entry.severe(),entry.reused()));
        }
        return new Row(base.title(),base.suite(),base.mode(),base.round(),cells);
    }
}
