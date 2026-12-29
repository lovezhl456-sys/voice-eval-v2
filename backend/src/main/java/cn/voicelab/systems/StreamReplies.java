package cn.voicelab.systems;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.common.Problem;
import cn.voicelab.control.Timeline;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.HashSet;
import java.util.Set;
import static cn.voicelab.common.Problem.require;

// STREAM 的编号、撤回和文字规则只在本协议内生效，收到失配消息仍按原有协议失败。
final class StreamReplies {
    private final Timeline log;
    private final Downlink downlink;
    private final ResponseTrace trace;
    private final Set<String> seen=new HashSet<>();
    private final StringBuilder text=new StringBuilder();
    private String active="";

    StreamReplies(Timeline log){
        this.log=log;
        downlink=new Downlink(log.trace.playout());
        trace=new ResponseTrace(log.trace,"stream");
    }
    boolean busy(){return !active.isEmpty()||downlink.available();}
    short[] frame(){return downlink.frame(log);}
    void accept(JsonNode event){
        String type=event.path("type").asText();
        String id=event.path("id").asText();
        if("start".equals(type)){
            require(id.matches("[a-z0-9_-]{1,80}") && active.isEmpty() && seen.add(id) && seen.size()<=64,
                    "回复编号重复或顺序异常");
            trace.start(id);
            active=id;text.setLength(0);return;
        }
        require(!active.isEmpty() && active.equals(id),"回复编号失配");
        switch(type){
            case "text.delta" -> {
                text.append(event.path("text").asText());
                require(text.length()<=4000,"回复过长");
                if(event.path("text").isTextual())trace.text(id,event.path("text").textValue());
            }
            case "audio.delta" -> downlink.audio(event.path("pcm").asText(),id,trace);
            case "release" -> {trace.release(id);log.add("play.release","被测端放行播放");}
            case "cancel","replace" -> {
                var reason=type.equals("replace")?PlayoutMeter.Removal.REPLACE:PlayoutMeter.Removal.CANCEL;
                downlink.clear(reason,trace.cancel(id),log.now());active="";
                log.add("play.clear","被测系统撤回未播声音");
            }
            case "done" -> {
                trace.done(id);
                if(!text.isEmpty())log.add("answer",text.toString());
                active="";
            }
            default -> throw new Problem("无法识别流式事件");
        }
    }
}
