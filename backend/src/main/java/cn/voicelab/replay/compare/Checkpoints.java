package cn.voicelab.replay.compare;

import cn.voicelab.replay.engine.Audit;
import cn.voicelab.replay.engine.Trial;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 每个动作都带生产路径操作后的整数状态。只允许在已验指纹的连续前缀上恢复。 */
public final class Checkpoints {
    private Checkpoints(){}
    public record Cursor(int position,int available,Trial.Step current,Trial.Step next,String prefix){}
    public static Cursor at(Trial.Detail d,int position){
        var steps=d.steps();
        require(position>=0&&position<=steps.size(),"请在留存的连续区间内选择步骤");
        require(steps.size()+d.summary().omitted()==d.summary().operations(),"过程长度与摘要不符");
        int seq=0;
        for(var row:steps)require(row.seq()==++seq,"记录缺失了前缀，不能从这里恢复");
        return new Cursor(position,steps.size(),position>0?steps.get(position-1):null,
                position<steps.size()?steps.get(position):null,Audit.stepsHash(steps.subList(0,position)));
    }
}
