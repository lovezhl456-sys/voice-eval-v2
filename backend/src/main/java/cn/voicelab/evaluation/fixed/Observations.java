package cn.voicelab.evaluation.fixed;

import cn.voicelab.library.probe.FrameTable;
import java.util.*;

/** 对端解码轨中的空槽是缺证。能量段内短暂的留白可连接成片段，但不计入同时有声。 */
public final class Observations {
    private Observations(){}
    public record Span(int from,int until) {}
    public record Step(String type,int index,int from,int until,int sent,Long actualUs,Long lastUs,
                       Integer overlapMs,Integer bothMs,Integer firstRemoteMs,String evidence) {}
    public record Check(List<Step> steps,List<Span> remoteSegments,List<Span> gaps,Integer firstBothMs,
                        Integer overlapMs,Integer bothMs,String rule) {}
    static boolean voice(short[] pcm,int frame){
        long sum=0;
        for(int i=frame*320;i<(frame+1)*320;i++)sum+=(long)pcm[i]*pcm[i];
        return sum>=320L*320*320;
    }
    private static List<Span> ranges(BitSet frames,int limit){
        var result=new ArrayList<Span>();
        for(int i=frames.nextSetBit(0);i>=0&&i<limit;){
            int end=Math.min(limit,frames.nextClearBit(i));
            result.add(new Span(i,end));
            i=frames.nextSetBit(end);
        }
        return List.copyOf(result);
    }
    public static Check measure(FrameTable.Manifest manifest,short[] caller,short[] remote,long[] rx,long[] tx,boolean hangup){
        int sent=tx.length;
        var missing=new BitSet(sent);
        var voiced=new BitSet(sent);
        var simultaneous=new BitSet(sent);
        var intervals=new BitSet(sent);
        int previous=-100;
        for(int i=0;i<sent;i++){
            if(i>=rx.length||rx[i]<0||remote.length<(i+1)*320){missing.set(i);previous=-100;continue;}
            if(!voice(remote,i))continue;
            voiced.set(i);
            if(voice(caller,i))simultaneous.set(i);
            if(i-previous<=13)intervals.set(previous,i+1);
            else intervals.set(i);
            previous=i;
        }
        var steps=new ArrayList<Step>();
        int overlap=0;
        for(var segment:manifest.segments()){
            int from=segment.from(),until=segment.until(),end=Math.min(sent,until),count=Math.max(0,end-from);
            boolean measured=count>0&&missing.get(from,end).cardinality()<count;
            boolean play="PLAY".equals(segment.type()),bye="HANGUP".equals(segment.type())&&hangup;
            Integer crossed=measured&&play?intervals.get(from,end).cardinality()*20:null;
            Integer both=measured&&play?simultaneous.get(from,end).cardinality()*20:null;
            if(crossed!=null)overlap+=crossed;
            int first=voiced.nextSetBit(from);
            String state=bye?"HANGUP":count==0?(from==until&&from<=sent&&!"HANGUP".equals(segment.type())?"ZERO":"NOT_SENT"):
                    count<until-from?"PARTIAL":!measured?"NO_RX":!missing.get(from,end).isEmpty()?"GAPS":
                    first==from?"ALREADY_VOICED":first>=0&&first<end?"VOICE":"SILENT";
            steps.add(new Step(segment.type(),segment.index(),from,until,count,count>0?tx[from]:null,count>0?tx[end-1]:null,
                    crossed,both,first>=0&&first<end?first*20:null,state));
        }
        boolean evidence=sent>missing.cardinality();
        return new Check(steps,ranges(intervals,sent),ranges(missing,sent),
                simultaneous.isEmpty()?null:simultaneous.nextSetBit(0)*20,evidence?overlap:null,
                evidence?simultaneous.cardinality()*20:null,"rms-320-v1 · 20 ms RMS ≥ 320，最多跨 240 ms 连续已收静音连接对端片段");
    }
}
