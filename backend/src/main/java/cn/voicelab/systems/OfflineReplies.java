package cn.voicelab.systems;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.common.Problem;
import cn.voicelab.control.Session;
import cn.voicelab.control.Timeline;
import com.fasterxml.jackson.databind.JsonNode;

/** 只在进程内投递，不能建立连接。两条协议交由各自的生产适配器解释。 */
public final class OfflineReplies implements Session {
    public interface Feed {
        void before(int frame);
        void inFlight(int frame);
    }
    private final StreamReplies stream;
    private final RealtimeReplies fish;
    private final Downlink normalized;
    private final ResponseTrace trace;
    private final Timeline log;
    private final Feed feed;
    private boolean active;

    public OfflineReplies(Timeline log,PlayoutMeter.Transport transport,Feed feed){
        this.log=log;this.feed=feed;
        stream=transport==PlayoutMeter.Transport.STREAM?new StreamReplies(log):null;
        fish=transport==PlayoutMeter.Transport.FISH?new RealtimeReplies(log,new RealtimeEvidence(log)):null;
        normalized=transport==PlayoutMeter.Transport.QUEUE?new Downlink(log.trace.playout()):null;
        trace=normalized==null?null:new ResponseTrace(log.trace,"recorder");
    }
    public void accept(JsonNode event,short[] samples){
        if(stream!=null){stream.accept(event);return;}
        if(fish!=null){fish.accept(event);return;}
        String id=event.path("id").asText("");
        switch(event.path("type").asText()){
            case "START" -> {trace.start(id);active=true;}
            case "AUDIO" -> normalized.normalized(samples,id,trace);
            case "DONE" -> {trace.done(id);active=false;}
            case "REPLACE","CANCEL","CLEAR" -> {
                var reason=switch(event.path("type").asText()){
                    case "CLEAR" -> PlayoutMeter.Removal.BUFFER_CLEAR;
                    case "REPLACE" -> PlayoutMeter.Removal.REPLACE;
                    default -> PlayoutMeter.Removal.CANCEL;
                };
                normalized.clear(reason,trace.cancel(id),log.now());active=false;
            }
            default -> throw new Problem("归一化队列不能解释该事件");
        }
    }
    public short[] tick(short[] input){
        int frame=log.now()/20;
        feed.before(frame);
        var pcm=stream!=null?stream.frame():fish!=null?fish.frame():normalized.frame(log);
        feed.inFlight(frame);
        return pcm;
    }
    public boolean busy(){
        return stream!=null?stream.busy():fish!=null?fish.busy():active||normalized.available();
    }
    @Override public void close(){ }
}
