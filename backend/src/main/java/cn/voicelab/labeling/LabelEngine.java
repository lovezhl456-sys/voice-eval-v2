package cn.voicelab.labeling;

import cn.voicelab.audio.Audio;
import cn.voicelab.audio.LocalSpeech;
import cn.voicelab.common.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.labeling.LabelPrediction.*;

@Component
final class LabelEngine {
    interface Sink {
        void begin(Meta meta);
        void receive(Part part);
    }
    private final LocalSpeech service;
    LabelEngine(LocalSpeech service){this.service=service;}
    boolean available(){return service.available();}

    void predict(String mode,String lang,short[] main,short[] other,int skip,Sink sink,BooleanSupplier stopped){
        predict(mode,lang,main,other,skip,sink,stopped,"",false);
    }
    void predict(String mode,String lang,short[] main,short[] other,int skip,Sink sink,BooleanSupplier stopped,
                 String batch,boolean more){
        if(mode.equals("basic")){
            basic(main,other,skip,sink);
            return;
        }
        require(available(),"本机语音引擎未连接，可保留录音并改用基础分段或手工标注");
        service.exchange(Map.of("lang",lang,"skip",skip,"group",batch,"more",more),main,other,stopped,in->{
            var meta=in.next(Meta.class);
            sink.begin(meta);
            for(int i=skip;i<meta.total();i++)sink.receive(in.next(Part.class));
            return null;
        });
    }
    // 无模型时显式选择的基础方式，只能按能量标出声音区间，不推断说话人或转写。
    static List<List<Integer>> energy(short[] x){
        List<List<Integer>> spans=new ArrayList<>();
        int start=-1,last=-1;
        for(int at=0;at<x.length;at+=Audio.SAMPLES){
            int ms=at/16;
            if(Audio.level(Audio.frame(x,at))>=140){
                if(start<0)start=ms;
                last=Math.min(x.length/16,ms+20);
            }
            if(start>=0&&(ms-last>=180 || last-start>=22000 || at+Audio.SAMPLES>=x.length)){
                if(last-start>=80)spans.add(List.of(start,last));
                start=-1;
            }
        }
        return spans;
    }
    static void basic(short[] main,short[] other,int skip,Sink sink){
        var list=energy(main);var peer=energy(other);
        sink.begin(new Meta(list.size(),Json.digest(List.of("energy-v1",list,peer)),peer,"基础分段 · 声音能量",180,180));
        for(int i=skip;i<list.size();i++){
            int end=list.get(i).get(1);
            List<Pause> gaps=i+1<list.size() && list.get(i+1).get(0)>end ?
                    List.of(new Pause(end,list.get(i+1).get(0),null)):List.of();
            sink.receive(new Part(list.get(i).get(0),end,"",List.of(),"none",null,gaps));
        }
    }
}
