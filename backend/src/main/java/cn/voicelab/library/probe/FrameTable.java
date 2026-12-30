package cn.voicelab.library.probe;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.*;
import java.util.*;
import java.util.function.Function;
import static cn.voicelab.common.Problem.require;

/** 主叫表用左闭右开帧区间。原始录音只右补零，静默和留听均占用实发帧。 */
public final class FrameTable {
    private FrameTable(){}
    public record Step(Integer gapMs,String clipId,String text) {}
    public record Draft(String flowId,int baseRevision,String title,List<Step> steps,Integer tailMs,String observation) {}
    public record Segment(String type,int index,int from,int until,ProbeClips.Clip clip) {}
    public record Window(String kind,int from,int until) {}
    public record Manifest(String compiler,Draft draft,List<Segment> segments,List<Window> windows,
                           int frames,String pcmHash,String rulesHash) {}
    public record Compiled(Manifest manifest,byte[] pcm) {}
    public static int silence(Integer ms,String name){
        require(ms!=null&&ms>=0&&ms<=180000,name+"须为 0 至 180000 毫秒");
        require(ms%20==0,name+"应按 20 毫秒对齐，可选 "+ms/20*20+" 或 "+(ms/20+1)*20+" 毫秒");
        return ms/20;
    }
    public static Compiled compile(Draft input,Function<String,ProbeClips.Material> source){
        require(input!=null&&input.steps()!=null&&!input.steps().isEmpty()&&input.steps().size()<=32,"请编排 1 至 32 段主叫音频");
        String title=Problem.label(input.title(),150,"流程名称");
        String observation=input.observation()==null?"":input.observation().strip();
        require(observation.length()<=500,"观察说明最多 500 字");
        short[] samples=new short[180*Audio.RATE];
        var list=new ArrayList<Segment>();
        var windows=new ArrayList<Window>();
        int frame=0,number=0;
        for(var step:input.steps()){
            String name="第 "+(++number)+" 段";
            require(step!=null&&step.clipId()!=null&&!step.clipId().isBlank(),name+" 需要选择与文案匹配的录音");
            int next=frame+silence(step.gapMs(),name+"前的静默");
            list.add(new Segment("SILENCE",number,frame,next,null));
            if(next>frame)windows.add(new Window("REMOTE_FIRST_VOICE",frame,next));
            var material=source.apply(step.clipId());
            var clip=material.clip();
            require(Objects.equals(clip.text(),step.text()),name+" 文案已变更，需更换录音或重新合成");
            frame=next+clip.frames();
            require(frame<=9000,"主叫总时长不能超过 180 秒，请调整后再锁定");
            System.arraycopy(material.samples(),0,samples,next*320,clip.samples());
            list.add(new Segment("PLAY",number,next,frame,clip));
            windows.add(new Window("BOTH_VOICED",next,frame));
        }
        int end=frame+silence(input.tailMs(),"末段留听");
        require(end<=9000,"含留听的总时长不能超过 180 秒");
        list.add(new Segment("LISTEN",number,frame,end,null));
        if(end>frame)windows.add(new Window("REMOTE_FIRST_VOICE",frame,end));
        list.add(new Segment("HANGUP",number,end,end,null));
        var draft=new Draft(input.flowId(),input.baseRevision(),title,List.copyOf(input.steps()),input.tailMs(),observation);
        byte[] pcm=Audio.raw(Arrays.copyOf(samples,end*320));
        return new Compiled(new Manifest("fixed-20ms-v1",draft,List.copyOf(list),List.copyOf(windows),end,
                Json.hash(pcm),Json.digest(List.of("rms-320-v1",windows,observation))),pcm);
    }
}
