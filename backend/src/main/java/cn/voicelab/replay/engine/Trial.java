package cn.voicelab.replay.engine;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.evaluation.Observation;
import java.util.*;
import static cn.voicelab.replay.model.Scene.*;

/** 实测时间只在对应的本地时钟内解释。WAV 和可比较的过程数据分别存取。 */
public record Trial(Detail detail,short[] caller,short[] assistant) {
    public record Share(int generation,int samples){}
    public record Step(int seq,int frame,Phase phase,String action,int turn,int generation,
                       int sourceSeq,int packet,int sourceSamples,int converted,int fragments,Long elapsedUs,
                       PlayoutMeter.Balance balance,long padding,List<Share> shares,String empty,boolean accepted) {}
    public record Ingress(int seq,int frame,Phase phase,int fragments,Long elapsedUs,boolean accepted,Event event){}
    public record Sent(int seq,int frame,long elapsedUs,int parts) {}
    public record Transport(int enqueued,int written,int received,int gaps,boolean terminal,Boolean acknowledged,
                            List<Sent> sent,List<Long> frameUs,String failure) {}
    public record Summary(int version,int frames,int peak,int peakFrame,int maxInFlight,Integer firstPacket,
                          Integer firstWrite,Integer firstVoice,Integer firstEmpty,Integer resumed,int operations,
                          int omitted,Integer omittedFrom,Integer omittedThrough,String scope,List<String> gaps,
                          String pcmHash,String stepHash,String resultHash,String verdict,String cause,
                          PlayoutMeter.Balance total,Long padding,Integer firstMs,Integer endMs) {}
    public record Detail(int version,Plan plan,Summary summary,List<Step> steps,List<Ingress> received,
                         PlayoutMeter.Snapshot snapshot,Observation observation,Transport transport,
                         List<Check> checks,List<Integer> ignored,String failure) {}
    public record Check(String kind,int step,int frame,String field,String expected,String actual){}
}
