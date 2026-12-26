package cn.voicelab.lab.perturbation;

import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 试验的输入和输出约定。持久化只使用 Input.withoutGrant 和 Result。 */
public final class Probe {
    private Probe(){}
    public static final String VERSION="audio-probe-1";
    public enum Kind { NOISE, DROP, MULAW }
    public record Input(List<String> samples,Kind kind,int seed,int rate,int level,boolean authorized){
        public Input {
            require(samples!=null&&!samples.isEmpty()&&samples.size()<=8,"请选择 1 至 8 条录音");
            require(samples.stream().allMatch(id->id!=null&&id.matches("[a-zA-Z0-9_-]{1,80}"))
                    &&new HashSet<>(samples).size()==samples.size(),"录音编号无效或重复");
            samples=List.copyOf(samples);
            require(kind!=null&&seed>=0&&rate>=0&&rate<=100,"请选择一种干扰，种子为非负整数，命中率为 0 至 100");
            require(kind==Kind.NOISE?level>=100&&level<=5000:level==0,"噪声峰值为 100 至 5000，其他干扰须设为 0");
        }
        public Input withoutGrant(){return new Input(samples,kind,seed,rate,level,false);}
    }

    public record Source(String id,String title,int durationMs,boolean demo){}
    public record Change(int atMs,String type){}
    public record Metrics(int clean,int altered,int lost,int gained,int episodes,int recovered,List<Change> changes){}
    public record Row(String sample,List<String> aliases,boolean demo,int durationMs,int frames,
                      int selected,List<Integer> hits,String original,String changed,int common,
                      Double lossA,Double lossB,Double delta,int rescued,int regressed,Metrics a,Metrics b){}
    public record Result(String version,String stamp,int requested,int groups,int triggered,int comparable,
                         Double lossA,Double lossB,Double delta,List<Row> rows){}
}
