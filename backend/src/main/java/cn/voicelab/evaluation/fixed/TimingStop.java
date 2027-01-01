package cn.voicelab.evaluation.fixed;

/** 写前、写后和挂断各自只报告实际判定的一个边界。挂断不占音频下标。 */
public record TimingStop(String stage,Integer frameIndex,long plannedUs,long decisionUs,long lagUs,
                         Boolean written,int guardMs,int sent,String clock) {
    enum Stage { DISPATCH, BEFORE_WRITE, AFTER_WRITE, PLANNED_BYE, BYE }

    static TimingStop check(Stage stage,int sent,int total,long decisionUs,int guardMs,String clock){
        boolean bye=stage==Stage.PLANNED_BYE||stage==Stage.BYE;
        boolean written=stage==Stage.AFTER_WRITE;
        int index=bye?total:written?sent-1:sent;
        if(index<0||index>total||bye&&sent!=total||!bye&&index>=total)
            throw new IllegalArgumentException("实发数与时序边界不符");
        if(!FixedPlayback.overLimit(decisionUs,index,guardMs))return null;
        long planned=index*(FrameCadence.PERIOD/1000);
        return new TimingStop(stage.name(),bye?null:index,planned,decisionUs,decisionUs-planned,
                bye?null:written,guardMs,sent,clock);
    }
}
