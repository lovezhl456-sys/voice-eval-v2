package cn.voicelab.audio;

import java.util.ArrayList;
import java.util.List;

/**
 * 单通、单声道、从空队列开始。接入方串行调用，取出和写轨之间可以撤回余量。
 * 仅保存各代整数和有界的清除记录。零值样点与非零样点有相同的队列归属。
 */
public final class PlayoutMeter {
    public enum Transport { STREAM, FISH, QUEUE }
    public enum Removal { CANCEL, REPLACE, BUFFER_CLEAR }
    public record Balance(long enqueued,long written,long cleared,long pending,long inFlight) {}
    public record Reply(Integer turn,int generation,Integer startMs,Integer endMs,Integer cancelMs,boolean ended,boolean cancelled,Balance samples) {}
    public record Clear(Integer ms,Removal cause,Integer generation,long samples) {}
    public record Snapshot(int version,Transport transport,int sourceRate,int rate,int frameSamples,
                           int endMs,String cause,boolean busy,long packets,long sourceSamples,
                           long rejectedSamples,long invalidPackets,long filteredPackets,long padding,
                           Balance total,List<Reply> replies,Balance unassigned,Integer anonymousEndMs,
                           int anonymousEvents,List<Clear> removals,int omittedRemovals) {}

    // 本通无编号、迟到或超出代次容量的声音保留在第 0 项，绝不挂到最近的一代。
    private static final int MAX_REPLIES=128, MAX_CLEARS=64;
    private final Part[] parts=new Part[MAX_REPLIES+1];
    private final List<Clear> removals=new ArrayList<>();
    private final Transport transport;
    private Part inFrame;
    private long packets,sourceSamples,rejectedSamples,invalidPackets,filteredPackets,padding;
    private int anonymousEvents,omittedRemovals;
    private Integer anonymousEnd;
    private volatile Snapshot frozen;

    private static final class Part {
        Integer turn,start,end,cancel;
        boolean ended,cancelled;
        long enqueued,written,cleared,pending,inFlight;
        Part next;
        Balance balance(){return new Balance(enqueued,written,cleared,pending,inFlight);}
    }
    public PlayoutMeter(Transport transport){
        this.transport=transport;
        parts[0]=new Part();
    }
    public boolean frozen(){return frozen!=null;}
    public Snapshot snapshot(){return frozen;}

    private Part part(int generation){
        int i=generation>0&&generation<=MAX_REPLIES?generation:0;
        if(parts[i]==null)parts[i]=new Part();
        return parts[i];
    }
    public void response(int generation,Integer turn,String event,int ms){
        if(frozen())return;
        var p=part(generation);
        Integer at=ms<0?null:ms;
        if(p==parts[0]){
            anonymousEvents++;
            if("end".equals(event))anonymousEnd=at;
            return;
        }
        p.turn=turn;
        switch(event){
            case "start" -> p.start=at;
            case "end" -> {p.ended=true;p.end=at;}
            case "cancel" -> {p.cancelled=true;p.cancel=at;}
            default -> { /* 只有首包时也保留其原始代次和话轮。 */ }
        }
    }
    public void invalid(){if(!frozen())invalidPackets++;}
    public void filtered(){if(!frozen())filteredPackets++;}
    public void decoded(int source,int converted,boolean accepted,int generation){
        if(frozen())return;
        packets++;sourceSamples+=source;
        if(!accepted){rejectedSamples+=converted;return;}
        if(converted==0)return;
        var p=part(generation);
        p.enqueued+=converted;
        p.pending+=converted;
    }
    // 同一帧可跨多包、多代。仅连接本帧用到的项，避免逐帧分配或扫描所有历史回答。
    public void take(int generation,int count){
        if(frozen()||count==0)return;
        var p=part(generation);
        if(p.inFlight==0){p.next=inFrame;inFrame=p;}
        p.pending-=count;
        p.inFlight+=count;
    }
    public void written(int frameSamples){
        if(frozen())return;
        long added=0;
        while(inFrame!=null){
            var p=inFrame;
            inFrame=p.next;
            p.next=null;
            added+=p.inFlight;
            p.written+=p.inFlight;
            p.inFlight=0;
        }
        padding+=frameSamples-added;
    }
    public void clear(Removal cause,int generation,int ms){
        if(frozen())return;
        long removed=0;
        for(var p:parts){
            if(p==null||p.pending==0)continue;
            removed+=p.pending;
            p.cleared+=p.pending;
            p.pending=0;
        }
        if(removals.size()<MAX_CLEARS)
            removals.add(new Clear(ms<0?null:ms,cause,generation>0&&generation<=MAX_REPLIES?generation:null,removed));
        else omittedRemovals++;
    }

    // 仅受控实验在队列锁内读取当前数值。读取不排空、不冻结，也不复制代次清单。
    public Balance current(){
        long entered=0,written=0,cleared=0,left=0,flight=0;
        for(Part p:parts)if(p!=null){
            entered+=p.enqueued;written+=p.written;cleared+=p.cleared;left+=p.pending;flight+=p.inFlight;
        }
        return new Balance(entered,written,cleared,left,flight);
    }
    public long padding(){return padding;}
    public void seal(int endMs,String cause,boolean busy){
        if(frozen())return;
        var replies=new ArrayList<Reply>();
        var all=new Part();
        for(int i=0;i<parts.length;i++){
            var p=parts[i];
            if(p==null)continue;
            all.enqueued+=p.enqueued;
            all.written+=p.written;
            all.cleared+=p.cleared;
            all.pending+=p.pending;
            all.inFlight+=p.inFlight;
            if(i>0)replies.add(new Reply(p.turn,i,p.start,p.end,p.cancel,p.ended,p.cancelled,p.balance()));
        }
        frozen=new Snapshot(1,transport,transport==Transport.QUEUE?Audio.RATE:24000,Audio.RATE,Audio.SAMPLES,endMs,cause,busy,packets,
                sourceSamples,rejectedSamples,invalidPackets,filteredPackets,padding,all.balance(),
                List.copyOf(replies),parts[0].balance(),anonymousEnd,anonymousEvents,List.copyOf(removals),omittedRemovals);
    }
}
