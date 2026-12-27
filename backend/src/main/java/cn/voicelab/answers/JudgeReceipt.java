package cn.voicelab.answers;

import static cn.voicelab.common.Problem.require;

/** 与工作台的 GPT 复核工作流共用回执口径。实际额度由共享网关原子预留、结算。 */
public final class JudgeReceipt {
    public static final String MODEL="gpt-6.3-astra";
    private JudgeReceipt(){}
    public static long cost(long x,long y,long read,long write){
        require(x>0&&x<=38000&&y>0&&y<=2048&&read>=0&&write>=0&&read+write<=x,"复核用量有误");
        return (x-read-write)*8000+read*400+write*10000+y*40000;
    }
}
