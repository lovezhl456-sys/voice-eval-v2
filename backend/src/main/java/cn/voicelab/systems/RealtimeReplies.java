package cn.voicelab.systems;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.control.Timeline;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.HashSet;
import java.util.Set;

// 上层负责 WebSocket 分片、连接和同步。只有完整的网关消息才进入回答及下行处理。
final class RealtimeReplies {
    private final Timeline log;
    private final Downlink downlink;
    private final ResponseTrace trace;
    private final RealtimeEvidence evidence;
    private final Set<String> cancelled=new HashSet<>();
    private boolean answering;

    RealtimeReplies(Timeline log,RealtimeEvidence evidence){
        this.log=log;
        this.evidence=evidence;
        downlink=new Downlink(log.trace.playout());
        trace=new ResponseTrace(log.trace,"gateway");
    }
    boolean busy(){return answering||downlink.available();}
    short[] frame(){return downlink.frame(log);}
    void accept(JsonNode e){
        String id=e.path("response_id").asText(e.path("response").path("id").asText(""));
        switch(e.path("type").asText()){
            case "response.created" -> {trace.start(id);answering=true;}
            case "response.text.delta","response.output_text.delta" -> {
                if(e.path("delta").isTextual())trace.text(id,e.path("delta").textValue());
            }
            case "response.output_audio.delta","response.audio.delta" -> {
                if(cancelled.contains(id)){
                    if(log.trace.playout()!=null)log.trace.playout().filtered();
                    trace.audio(id);
                    return;
                }
                downlink.audio(e.path("delta").asText(),id,trace);
                if(downlink.available())evidence.received();
                answering=true;
            }
            case "response.output_audio_transcript.done","response.audio_transcript.done" -> log.add("answer",e.path("transcript").asText());
            case "response.done" -> {
                answering=false;
                if("cancelled".equals(e.path("response").path("status").asText())) clear(id,PlayoutMeter.Removal.CANCEL);
                else trace.done(id);
            }
            case "output_audio_buffer.cleared" -> clear(id,PlayoutMeter.Removal.BUFFER_CLEAR);
            case "response.cancelled" -> clear(id,PlayoutMeter.Removal.CANCEL);
        }
    }
    private void clear(String id,PlayoutMeter.Removal cause) {
        if(!id.isBlank() && !cancelled.add(id))return;
        downlink.clear(cause,trace.cancel(id),log.now());
        answering=false; log.add("play.clear","实时端要求停播");
    }
}
