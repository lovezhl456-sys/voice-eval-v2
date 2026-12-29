package cn.voicelab.control;

import cn.voicelab.audio.VoiceActivity;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Consumer;
import cn.voicelab.common.Problem;
import cn.voicelab.audio.Audio;

public class Timeline {
    public record Event(int ms,String type,String text) {}
    private final List<Event> events = new CopyOnWriteArrayList<>();
    public final TraceLog trace=new TraceLog();
    private volatile int at;
    // 只在本侧媒体线程内复用当前帧的测量。换帧、换数组或读取一次后均重新计算。
    private short[] measuredFrame;
    private int measuredLevel;
    private volatile String error;
    private final Consumer<String> beforeMedia;
    public final MediaObserver observer;
    public Timeline(){this(message->{});}
    public Timeline(Consumer<String> beforeMedia){this(beforeMedia,null);}
    public Timeline(Consumer<String> beforeMedia,MediaObserver observer){
        this.beforeMedia=beforeMedia;this.observer=observer;
    }
    // 通话前的进度不推进媒体时钟，也不写入收发音轨。
    public void preparing(String message){beforeMedia.accept(message);}
    public void at(int ms) { if(measuredFrame!=null)measuredFrame=null;at=ms;trace.media(ms); }
    public void playout(TraceLog.Generation owner,short[] frame){
        if(!trace.needsVoice(owner))return;
        if(VoiceActivity.voicedLevel(measureOutput(frame)))trace.voiced(owner);
    }
    public void mixedPlayout(List<TraceLog.Generation> owners,short[] frame){
        if(VoiceActivity.voicedLevel(measureOutput(frame)))trace.ambiguous(owners);
    }
    // 直连和电话主叫的首声探测均复用同一帧的评分音量。
    public int measureOutput(short[] frame){
        measuredLevel=Audio.level(frame);
        measuredFrame=frame;
        return measuredLevel;
    }
    public int outputLevel(short[] frame){
        if(measuredFrame==null)return Audio.level(frame);
        boolean same=frame==measuredFrame;
        measuredFrame=null;
        return same?measuredLevel:Audio.level(frame);
    }
    public int now() {return at;}
    public void add(String type, String text) {
        if (events.size()<1024) events.add(new Event(at,type,text==null?"":text.substring(0,Math.min(text.length(),800))));
        else trace.legacyDrop();
    }
    public void record(Event e) {if(events.size()<1024)events.add(e);else trace.legacyDrop();}
    public void fail(String message) { error=message; }
    public void check() { if(error!=null) throw new Problem(error); }
    public List<Event> events() {return List.copyOf(events);}
}
