package cn.voicelab.jobs.probe;

import cn.voicelab.evaluation.fixed.FixedPlayback;
import java.util.Set;

/** 归档时只摘取统计量和保护边界。逐帧时序、地址、原始通知及音频标识均不进入下载。 */
public record ProbeTiming(String clock,Integer guardMs,Long startLagUs,Long ackToOriginUs,
                          Long p95LagUs,Long p99LagUs,Long maxLagUs,Integer overGuard,
                          Long hangupUs,Long byeSentUs,Stop stop,boolean legacy,Coverage coverage) {
    private static final Set<String> CLOCKS=Set.of("DARWIN_DEADLINE","DARWIN_TIMER","JAVA_KQUEUE",
            "JAVA_PARK","JAVA_FALLBACK","JAVA_SPIN","NOT_STARTED");
    private static final Set<String> STAGES=Set.of("DISPATCH","BEFORE_WRITE","AFTER_WRITE","PLANNED_BYE","BYE");
    private static String known(String value,Set<String> allowed){
        return value!=null&&allowed.contains(value)?value:null;
    }

    public ProbeTiming {clock=known(clock,CLOCKS);}

    public record Stop(String stage,Integer frameIndex,Long plannedUs,Long decisionUs,Long lagUs,
                       Boolean written,Integer guardMs,int sent,String clock) {
        public Stop {
            stage=known(stage,STAGES);
            clock=known(clock,CLOCKS);
        }
    }

    public record Coverage(int received,int missing,int decoded) {}

    static ProbeTiming capture(FixedPlayback.Report report){
        var t=report.timing();
        int missing=report.checks().gaps().stream().mapToInt(g->g.until()-g.from()).sum();
        var coverage=new Coverage(t.sentUs().length-missing,missing,report.rx().decoded());
        var s=t.stop();
        var stop=s==null?null:new Stop(s.stage(),s.frameIndex(),s.plannedUs(),s.decisionUs(),s.lagUs(),
                s.written(),s.guardMs(),s.sent(),s.clock());
        boolean any=t.sentUs().length>0;
        return new ProbeTiming(t.clock(),t.guardMs(),any?t.startLagUs():null,t.ackToOriginUs(),
                any?t.p95LagUs():null,any?t.p99LagUs():null,any?t.maxLagUs():null,t.overGuard(),
                t.hangupUs(),t.byeSentUs(),stop,false,coverage);
    }
}
