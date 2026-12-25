package cn.voicelab.systems;

import cn.voicelab.control.Timeline;
import com.fasterxml.jackson.databind.JsonNode;

// 仅摘要网关已上报的事件。网关处理进度与本机播放时间分开，不据此改写计分。
final class RealtimeEvidence {
    private final Timeline log;
    private int gates,frames,firstVoice=-1,firstChunk=-1,maxFrame=-1,lastInput=-1,atd=-1,stops;
    RealtimeEvidence(Timeline log){this.log=log;}
    private static int millis(JsonNode e,String name){
        var field=e.path(name);
        if(!field.isNumber())return -1;
        double v=field.asDouble();
        return v>=0&&v<=3_600_000?(int)Math.round(v):-1;
    }
    private void gate(String state,String description){
        if(++gates<=24)log.add("realtime.gate."+state,description);
    }
    void note(JsonNode message){
        switch(message.path("type").asText()){
            case "amphion.frame" -> {
                frames++;
                maxFrame=Math.max(maxFrame,millis(message,"frame_ms"));
                lastInput=Math.max(lastInput,millis(message,"input_ms"));
            }
            case "fish.atd" -> atd=Math.max(atd,millis(message,"end_ms"));
            case "fish.gate_wait" -> gate("wait","回答音频已在网关待播，等候开口许可");
            case "fish.gate_open" -> gate("open","网关已放行待播音频");
            case "fish.gate_revoked" -> gate("revoked","用户又开始说话，网关撤回待播音频");
            case "fish.gate_inherited" -> gate("inherited","沿用既有开口许可");
            case "fish.loop_guard" -> gate("loop","网关触发重复保护");
            case "amphion.atd_yield" -> gate("yield","网关上报辅助让话事件");
            case "input_audio_buffer.speech_stopped" -> {
                int end=millis(message,"audio_end_ms");
                if(end>=0&&++stops<=12)log.add("realtime.detected","检测器报告的发言终点为输入第 "+end+" ms");
            }
            case "response.created" -> {
                if(firstVoice<0){
                    firstVoice=log.now();
                    log.add("realtime.responding","网关开始一轮回答，尚未核对实际播放");
                }
            }
        }
    }
    void received(){
        if(firstChunk>=0)return;
        firstChunk=log.now();
        log.add("realtime.chunk","首个下行音频包抵达，实际起声以助手音轨为准");
    }
    void finish(){
        if(frames>0&&maxFrame>=0)log.add("realtime.frames","收到 "+frames+" 次帧统计，所报单帧最慢 "+maxFrame+" ms");
        if(atd>=0&&lastInput>=0)log.add("realtime.processed","最后上报的输入进度 "+lastInput+" ms，检测进度 "+atd+" ms");
        if(gates>24||stops>12)log.add("realtime.omitted","为保留计分证据，重复网关事件已折叠");
    }
}
