package cn.voicelab.regression.probe;

/** 额度基于计划全历史。只用完当天额度时保持授权，不制造周期性受阻流水。 */
enum Quota {
    AVAILABLE(""), DAILY_FULL("今日次数已满"), TOTAL_LIMIT("累计次数已用完"), BUDGET_LIMIT("剩余额度不足下一通预留");

    final String notice;
    Quota(String notice){this.notice=notice;}
    boolean exhausted(){return this==TOTAL_LIMIT||this==BUDGET_LIMIT;}

    static Quota of(ProbePlans.Spec spec,int count,long amount,int today){
        return of(spec.limits(),spec.choice().reserveMicros(),count,amount,today);
    }

    static Quota of(cn.voicelab.jobs.probe.ProbePolicy.Limits limits,long nextCost,int count,long amount,int today){
        if(count>=limits.total())return TOTAL_LIMIT;
        if(limits.budgetMicros()-amount<nextCost)return BUDGET_LIMIT;
        return today>=limits.daily()?DAILY_FULL:AVAILABLE;
    }
}
