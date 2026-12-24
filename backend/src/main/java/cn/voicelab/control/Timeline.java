package cn.voicelab.control;

import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import cn.voicelab.common.Problem;

public class Timeline {
    public record Event(int ms,String type,String text) {}
    private final List<Event> events = new CopyOnWriteArrayList<>();
    private volatile int at;
    private volatile String error;
    public void at(int ms) { at=ms; }
    public int now() {return at;}
    public void add(String type, String text) {
        if (events.size()<1024) events.add(new Event(at,type,text==null?"":text.substring(0,Math.min(text.length(),800))));
    }
    public void record(Event e) {if(events.size()<1024)events.add(e);}
    public void fail(String message) { error=message; }
    public void check() { if(error!=null) throw new Problem(error); }
    public List<Event> events() {return List.copyOf(events);}
}
