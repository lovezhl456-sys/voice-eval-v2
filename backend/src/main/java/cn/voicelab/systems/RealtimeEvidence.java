package cn.voicelab.systems;

import cn.voicelab.control.Timeline;
import com.fasterxml.jackson.databind.JsonNode;

// 仅摘要网关已上报的事件。网关处理进度与本机播放时间分开，不据此改写计分。
final class RealtimeEvidence {
    private final Timeline log;
    private int gates,frames,firstVoice=-1,firstChunk=-1,maxFrame=-1,lastInput=-1,atd=-1,stops;
    private int windowPeak=-1,peakReport=-1;
    private boolean failed;
    RealtimeEvidence(Timeline log){this.log=log;}
    // 服务端报错后通常紧接着关闭连接。不同线程回调时仍保留第一项故障。
    synchronized void failOnce(String reason){
        if(failed)return;
        failed=true;
        log.fail(reason);
    }
    String modelFailure(JsonNode event){
        var error=event.path("error");
        if("atd_gate_timeout".equals(error.path("code").asText())
                ||"等待 ATD 确认超时，已丢弃缓冲音频".equals(error.path("message").asText())){
            gate("timeout","未取得 ATD 开口许可，网关丢弃待播音频");
            return "等待 ATD 开口许可超时，待播音频未放行";
        }
        // 不记录任意服务端报错原文，其中可能含转写、目标地址或凭据。
        return "实时模型报告错误";
    }
    private static int millis(JsonNode e,String name){
        var field=e.path(name);
        if(!field.isNumber())return -1;
        double v=field.asDouble();
        return v>=0&&v<=3_600_000?(int)Math.round(v):-1;
    }
    private void gate(String state,String description){
        if(++gates<=24){
            log.add("realtime.gate."+state,description);
            log.trace.reported(null,"vad",state,"gateway",null);
        }else log.trace.omitted();
    }
    private void resume(JsonNode message){
        if("withdrawn".equals(message.path("action").asText())){
            gate("withdrawn","推理端已中止未播出的旧稿，继续听新语音");
            return;
        }
        int quiet=millis(message,"quiet_ms");
        if(quiet<0||quiet>60_000)return;
        // 只接受已知动作，网关的原文、识别结果、任意字段一概不抄进事件。
        String cue=switch(message.path("reason").asText()){
            case "open" -> "句子可能未说完";
            case "topic" -> "可能只说了话题";
            case "uncertain" -> "句尾读音有歧义";
            case "detail" -> "提问可能还有补充条件";
            case "modifier" -> "修饰成分待补";
            case "object" -> "可能缺少宾语";
            case "qualifier" -> "提问限定词待补";
            default -> "句尾待确认";
        };
        String timing="，距上次检测到人声 "+quiet+" ms";
        switch(message.path("action").asText()){
            case "hold" -> gate("hold",cue+"，继续听"+timing);
            case "continued" -> gate("continued","检测到续说，撤销之前的句末判断"+timing);
            case "reheard" -> gate("reheard","用本通的完整问句复核续说内容"+timing);
            case "grounded" -> gate("grounded","按本轮完整问句核对回答对象和条件"+timing);
            case "clarify" -> {
                switch(message.path("reason").asText()){
                    case "uncertain" -> gate("clarify","分段与整句听到的名称不一致，改用澄清问句");
                    case "reference" -> gate("clarify","首问缺少具体比较对象，改用澄清问句");
                }
            }
            case "context" -> gate("context","用本通的完整说明句核对话题"+timing);
            case "expired" -> gate("expired","等候到期，交回模型判断"+timing);
            case "fallback" -> gate("fallback",
                    ("timeout".equals(message.path("reason").asText())?"短段识别未及时完成":"短段判断不可用")+"，交回模型判断"+timing);
        }
    }
    void note(JsonNode message){
        switch(message.path("type").asText()){
            case "session.updated" -> {
                var session=message.path("session");
                int preload=millis(session,"startup_probe_ms");
                var reused=session.path("startup_probe_reused");
                if(reused.isBoolean()&&reused.booleanValue()){
                    var age=session.path("startup_probe_age_ms");
                    if(!session.has("startup_probe_ms")&&age.isIntegralNumber()&&age.canConvertToInt()
                            &&age.intValue()>=0&&age.intValue()<600_000){
                        log.trace.reported(null,"setup","probe_reused","gateway",age.intValue());
                        log.add("realtime.probe.reused","沿用 "+age.intValue()+" ms 前的静音自检，本通单独建连");
                    }
                }else if((reused.isMissingNode()||reused.isBoolean())&&preload>=0&&preload<=20_000){
                    log.trace.reported(null,"setup","probe","gateway",preload);
                    log.add("realtime.preload","就绪前的独立静音自检 "+preload+" ms，已含在会话设置耗时内");
                }
            }
            case "amphion.frame" -> {
                frames++;
                maxFrame=Math.max(maxFrame,millis(message,"frame_ms"));
                // 引擎间隔若干帧上报。保存各窗口最大值中的最大值，重叠窗口不重复计次。
                int peak=millis(message,"frame_ms_max");
                if(peak>windowPeak){
                    windowPeak=peak;
                    var step=message.path("frame");
                    peakReport=step.isIntegralNumber()&&step.canConvertToInt()&&step.intValue()>0?step.intValue():-1;
                }
                lastInput=Math.max(lastInput,millis(message,"input_ms"));
            }
            case "fish.atd" -> atd=Math.max(atd,millis(message,"end_ms"));
            case "fish.gate_wait" -> gate("wait","回答音频已在网关待播，等候开口许可");
            case "fish.gate_spent" -> gate("spent","本轮已播完且没有新的用户话轮，后续草稿未播出");
            case "fish.gate_open" -> gate("open","网关已放行待播音频");
            case "fish.gate_revoked" -> gate("revoked","用户又开始说话，网关撤回待播音频");
            case "fish.gate_inherited" -> gate("inherited","沿用既有开口许可");
            case "fish.loop_guard" -> gate("loop","网关触发重复保护");
            case "amphion.atd_yield" -> gate("yield","网关上报辅助让话事件");
            case "amphion.resume" -> resume(message);
            case "input_audio_buffer.speech_stopped" -> {
                int end=millis(message,"audio_end_ms");
                if(end>=0&&++stops<=12){
                    log.trace.reported(null,"vad","detected","input",end);
                    log.add("realtime.detected","检测器报告的发言终点为输入第 "+end+" ms");
                }else if(end>=0)log.trace.omitted();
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
        if(windowPeak>=0)log.add("realtime.frame.peak","统计窗口内单帧峰值 "+windowPeak+" ms"
                +(peakReport>0?"，首次随第 "+peakReport+" 帧上报":""));
        if(atd>=0&&lastInput>=0)log.add("realtime.processed","最后上报的输入进度 "+lastInput+" ms，检测进度 "+atd+" ms");
        if(gates>24||stops>12)log.add("realtime.omitted","为保留计分证据，重复网关事件已折叠");
    }
}
