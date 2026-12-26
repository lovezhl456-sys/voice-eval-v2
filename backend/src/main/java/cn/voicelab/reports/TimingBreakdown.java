package cn.voicelab.reports;

import java.util.*;
import static cn.voicelab.reports.DecisionScope.*;

/** 以话轮为单位记录共同分母。保留原始负值及未参与插值的样本，不将估计的分位数当作某通录音。 */
final class TimingBreakdown {
    private TimingBreakdown(){}
    record Point(int row,int turn,List<Integer> values,List<String> reasons) {}
    record Series(Integer p50,Integer p95,Integer deltaP95,Integer pairedDeltaP95,List<Integer> order) {}
    record Slice(List<Integer> columns,int count,int excluded,int low,int high,int fraction,List<Series> series) {}
    record Summary(List<Point> points,Slice all,List<Slice> pairs,int withoutTiming) {}

    static Summary analyze(List<Row> rows,int width){
        List<Point> points=new ArrayList<>();
        int skipped=0;
        for(int row=0;row<rows.size();row++){
            List<Evidence> calls=rows.get(row).calls();
            int turns=calls.stream().filter(Objects::nonNull).mapToInt(e->Math.max(e.waits().size(),
                    e.origin()==null?0:e.origin().turns())).max().orElse(0);
            if(turns==0){skipped++;continue;}
            for(int i=0;i<turns;i++){
                var values=new ArrayList<Integer>();
                var reasons=new ArrayList<String>();
                for(Evidence e:calls){
                    Integer value=e==null||e.waits().size()<=i?null:e.waits().get(i);
                    values.add(value);
                    reasons.add(reasonFor(e,i,value));
                }
                points.add(new Point(row,i+1,values,reasons));
            }
        }
        var indices=new ArrayList<Integer>();
        var pairs=new ArrayList<Slice>();
        for(int i=0;i<width;i++){
            indices.add(i);
            if(width>2&&i>0)pairs.add(slice(points,List.of(0,i)));
        }
        return new Summary(points,slice(points,indices),pairs,skipped);
    }

    private static String reasonFor(Evidence e,int i,Integer value){
        if(e==null)return "缺测";
        if(!"DONE".equals(e.status()))return exclusion(e.status(),e.verdict());
        if(value!=null)return value<0?"抢答":"";
        if(e.recognition())return "纯识别";
        if("SILENT".equals(e.verdict()))return "未回应";
        if(i>=e.waits().size())return "缺话轮";
        return "无首声证据";
    }

    private static Slice slice(List<Point> points,List<Integer> columns){
        var common=new ArrayList<Integer>();
        for(int i=0;i<points.size();i++){
            Point p=points.get(i);
            if(columns.stream().allMatch(v->p.reasons().get(v).isEmpty()))common.add(i);
        }
        var series=new ArrayList<Series>();
        Integer base=null;
        for(int col:columns){
            var order=common.stream().sorted(Comparator.comparingInt(i->points.get(i).values().get(col))).toList();
            var values=order.stream().map(i->points.get(i).values().get(col)).toList();
            Integer p95=Reports.p95(values);
            var diffs=col==0?List.<Integer>of():order.stream().map(i->{
                var v=points.get(i).values();return v.get(col)-v.get(0);
            }).toList();
            series.add(new Series(TrendMetrics.median(values),p95,base==null?null:p95-base,Reports.p95(diffs),order));
            if(col==0)base=p95;
        }
        int n=common.size(),pos=Math.max(n-1,0)*95;
        return new Slice(columns,n,points.size()-n,pos/100,(pos+99)/100,pos%100,series);
    }
}
