package cn.voicelab.lab.perturbation;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.lab.trials.TrialStore;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.lab.perturbation.Probe.*;

/** 原声权限每次读取时重查。试听没有临时文件，保存根据冻结配置在服务端重新计算。 */
@Service
public class Perturbation {
    private final ProbeSources sources;
    private final TrialStore trials;
    Perturbation(ProbeSources sources,TrialStore trials){this.sources=sources;this.trials=trials;}

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public List<Source> sources(){return sources.list();}

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public Result preview(Input input){
        return evaluate(input,sources.resolve(input));
    }

    @Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
    public byte[] audio(Input input,String stamp,String sample,boolean changed){
        var groups=sources.resolve(input);
        checkStamp(input,groups,stamp);
        var selected=groups.stream().map(ProbeSources.Group::primary)
                .filter(entry->entry.source().id().equals(sample)).findFirst()
                .orElseThrow(()->new Problem("请选择当前结果中的同源代表录音"));
        var pcm=sources.read(selected);
        return Audio.wav(changed?Disturbance.apply(pcm,input).changed():pcm);
    }

    @Transactional(isolation=Isolation.REPEATABLE_READ)
    public String save(Input input,String stamp,String requestId){
        var groups=sources.resolve(input);
        checkStamp(input,groups,stamp);
        var result=evaluate(input,groups);
        String condition=switch(input.kind()){
            case NOISE -> "加噪";
            case DROP -> "帧缺失";
            case MULAW -> "PCMU 回环";
        };
        String title="同源干扰 · "+condition+" · "+result.groups()+" 组";
        return trials.save("perturbation",requestId,title,input.withoutGrant(),result);
    }

    static String stamp(Input input,List<ProbeSources.Group> groups){
        var sources=groups.stream().map(g->List.of(g.primary().source().id(),g.primary().track(),
                g.primary().group(),Optional.ofNullable(g.primary().selection()).map(Json::digest).orElse(""),g.aliases())).toList();
        return Json.digest(List.of(VERSION,input.withoutGrant(),sources));
    }

    private static void checkStamp(Input input,List<ProbeSources.Group> groups,String expected){
        if(!stamp(input,groups).equals(expected))throw new Problem(409,"来源或参数已改变，请重新预览");
    }

    private Result evaluate(Input input,List<ProbeSources.Group> groups){
        var rows=new ArrayList<Row>();
        long totalSamples=0;
        for(var group:groups){
            var source=group.primary().source();
            short[] pcm=sources.read(group.primary());
            totalSamples+=pcm.length;
            require(totalSamples<=120L*Audio.RATE,"原声总时长超过 120 秒");
            var pair=Disturbance.apply(pcm,input);
            var comparison=Detection.compare(pair);
            rows.add(new Row(source.id(),List.copyOf(group.aliases()),source.demo(),source.durationMs(),
                    comparison.frames(),pair.selected(),pair.hits(),digest(pcm),digest(pair.changed()),
                    comparison.common(),comparison.lossA(),comparison.lossB(),comparison.delta(),
                    comparison.rescued(),comparison.regressed(),comparison.a(),comparison.b()));
        }
        return summarize(input,stamp(input,groups),rows);
    }

    // 避免将数据库原声键作为公开试听地址写入历史。
    private static String digest(short[] pcm){return Json.digest(List.of(VERSION,Json.hash(Audio.wav(pcm))));}

    static Result summarize(Input input,String stamp,List<Row> rows){
        int triggered=0,count=0;
        double a=0,b=0,delta=0;
        for(var row:rows){
            if(row.hits().isEmpty())continue;
            triggered++;
            if(row.common()==0)continue;
            count++;
            a+=row.lossA();b+=row.lossB();delta+=row.delta();
        }
        return new Result(VERSION,stamp,input.samples().size(),rows.size(),triggered,count,
                count==0?null:a/count,count==0?null:b/count,count==0?null:delta/count,List.copyOf(rows));
    }
}
