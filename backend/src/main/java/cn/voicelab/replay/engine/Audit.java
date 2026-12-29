package cn.voicelab.replay.engine;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.common.Json;
import cn.voicelab.evaluation.Observation;
import cn.voicelab.replay.model.Scene.Signal;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import static cn.voicelab.replay.engine.Trial.*;

/**
 * 通后核算。只用输入信号、接收次序和实际 PCM 建立预期，不调用入队、重采样或生产计量方法。
 * 实际每包 3 个 24 kHz 采样对应两个 16 kHz 位置，奇位置取相邻两个点的中值。
 */
public final class Audit {
    private Audit(){}
    private static MessageDigest hash(){
        try{return MessageDigest.getInstance("SHA-256");}
        catch(NoSuchAlgorithmException e){throw new IllegalStateException(e);}
    }
    public static String pcmHash(short[] pcm){
        var b=ByteBuffer.allocate(pcm.length*2).order(ByteOrder.LITTLE_ENDIAN);
        for(short value:pcm)b.putShort(value);
        return Json.hash(b.array());
    }
    public static String stepsHash(List<Step> steps){
        var digest=hash();
        for(var s:steps){
            var normalized=List.of(s.seq(),s.frame(),s.phase(),s.action(),s.turn(),s.generation(),s.sourceSeq(),
                    s.packet(),s.sourceSamples(),s.converted(),s.balance(),s.padding(),s.shares(),s.empty(),s.accepted());
            digest.update(Json.write(normalized).getBytes(java.nio.charset.StandardCharsets.UTF_8));
        }
        return HexFormat.of().formatHex(digest.digest());
    }
    public static String resultHash(Observation o,PlayoutMeter.Snapshot end){
        return Json.digest(Arrays.asList(end,o==null?null:o.verdict(),o==null?null:o.firstMs(),o==null?null:o.stopMs()));
    }
    private static int value(Signal s,int i,boolean queue){
        return s.hz()==0?s.level():(int)Math.round(s.level()*StrictMath.sin((i+s.offset())*2*StrictMath.PI*s.hz()/(queue?16000:24000)));
    }
    private static int append(List<Signal> parts,short[] fifo,int offset,boolean queue){
        int n=0;
        for(var part:parts)n+=part.samples();
        int[] src=new int[n];
        int p=0;
        for(var part:parts)for(int k=0;k<part.samples();k++)src[p++]=value(part,k,queue);
        int length=queue?n:n*2/3;
        for(int i=0;i<length;i++){
            int k=queue?i:i*3/2;
            fifo[offset+i]=(short)(queue||(i&1)==0?src[k]:(src[k]+src[k+1]+1)>>1);
        }
        return length;
    }
    private static void verify(List<Check> result,Step s,String name,long expected,long actual){
        if(expected!=actual&&result.size()<64)
            result.add(new Check("COUNT",s.seq(),s.frame(),name,""+expected,""+actual));
    }
    private static void counts(List<Check> result,Step s,PlayoutMeter.Balance b,int total,int used,int removed,int left,int inFlight){
        verify(result,s,"enqueued",total,b.enqueued());
        verify(result,s,"written",used,b.written());
        verify(result,s,"cleared",removed,b.cleared());
        verify(result,s,"pending",left,b.pending());
        verify(result,s,"inFlight",inFlight,b.inFlight());
    }
    public static List<Check> check(List<Step> steps,List<Ingress> source,short[] pcm,PlayoutMeter.Snapshot end,int omitted){
        if(end==null)return List.of();
        var result=new ArrayList<Check>();
        var cancelled=new HashSet<Integer>();
        int max=source.stream().mapToInt(e->e.event().samples()).sum();
        short[] fifo=new short[max];
        int head=0,takenStart=0,total=0,cleared=0,inFlight=0,used=0,offset=0,at=0;
        boolean queue=end.transport()==PlayoutMeter.Transport.QUEUE;
        boolean gateway=end.transport()==PlayoutMeter.Transport.FISH;
        for(var s:steps){
            if(s.sourceSeq()>0){
                var input=source.get(at++).event();
                int id=input.generation();
                if(s.accepted())switch(input.kind()){
                    case AUDIO -> {
                        if(!gateway||!cancelled.contains(id))total+=append(input.signal(),fifo,total,queue);
                    }
                    case CLEAR,REPLACE,CANCEL -> {
                        if(!gateway||id==0||cancelled.add(id)){
                            cleared+=total-head;
                            head=total;
                        }
                    }
                    default -> { }
                }
            }else switch(s.action()){
                case "TAKE" -> {takenStart=head;inFlight=Math.min(total-head,320);head+=inFlight;}
                case "WRITE" -> {
                    for(int i=0;i<320;i++){
                        int want=i<inFlight?fifo[takenStart+i]:0;
                        if(offset+i>=pcm.length||pcm[offset+i]!=want){
                            if(result.size()<64)result.add(new Check("PCM",s.seq(),s.frame(),"pcm["+(offset+i)+"]",""+want,
                                    offset+i>=pcm.length?"无":""+pcm[offset+i]));
                            break;
                        }
                    }
                    used+=inFlight;offset+=320;inFlight=0;
                }
                default -> { }
            }
            counts(result,s,s.balance(),total,used,cleared,total-head,inFlight);
            verify(result,s,"padding",offset-used,s.padding());
        }
        if(omitted==0&&!steps.isEmpty()){
            var s=steps.getLast();
            counts(result,s,end.total(),total,used,cleared,total-head,inFlight);
            verify(result,s,"samples",offset,pcm.length);
            verify(result,s,"endMs",offset/16,end.endMs());
            verify(result,s,"padding",offset-used,end.padding());
        }
        return List.copyOf(result);
    }
}
