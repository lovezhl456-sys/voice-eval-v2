package cn.voicelab.systems;

import cn.voicelab.control.TraceLog;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.Set;

/** 两条受管语音路线的只读诊断。时间轴保留收包时刻与被测端本地进度，不参与判轮和评分。 */
final class StreamEvidence {
    private static final Set<String> END=Set.of("turn_start","eager","turn_end","eot_hold","eot_release",
            "resumed","continuation_wait","recovered_end","wait_for_user","tail_check","near_request");
    private static final Set<String> SPEECH=Set.of("asr_first","asr_stable","asr_final","asr_failed");
    private static final Set<String> RESPONSE=Set.of("draft","draft_reuse","draft_continued","draft_revised",
            "draft_failed","withdraw","commit_draft","commit_final","llm_first","reply_local","first_clause",
            "response_complete","response_limited","goal_correction","goal_cancel","goal_switch","goal_follow_up");
    private static final Set<String> SYNTH=Set.of("tts_request","tts_audio","draft_audio_hit","draft_audio_miss");
    private static final Set<String> LIVE=Set.of("delegated","delegate_request","delegate_ready","delegate_sent",
            "delegate_ack","delegate_cancel","delegate_spoken","delegate_unheard","delegate_control_failed",
            "delegate_bill","delegate_limit","delegate_receipt","delegate_failed","waiting_audio","waiting_expired");
    private final TraceLog trace;
    private final boolean java,live;
    private int count;

    StreamEvidence(TraceLog trace,Target target){
        this.trace=trace;
        java=target.gptPhone();
        live=target.gptLive();
    }
    private String stage(String name){
        if(live && LIVE.contains(name))return "llm";
        if(!java)return null;
        if(END.contains(name))return "vad";
        if(SPEECH.contains(name))return "asr";
        if(RESPONSE.contains(name))return "llm";
        if(SYNTH.contains(name))return "tts";
        return null;
    }
    void accept(JsonNode event){
        if(!java&&!live)return;
        String name=event.path("name").asText("");
        String stage=stage(name);
        // 内部周期采样不保留，避免挤占实播证据。只取枚举名称与合法整数。
        if(stage==null)return;
        JsonNode at=event.path("at_ms");
        if(count>=160 || !at.isIntegralNumber() || !at.canConvertToInt() || at.intValue()<0 || at.intValue()>600000){
            trace.omitted();
            return;
        }
        count++;
        trace.reported(null,stage,name,"gateway",at.intValue());
    }
}
