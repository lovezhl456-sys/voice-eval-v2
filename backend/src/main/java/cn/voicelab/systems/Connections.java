package cn.voicelab.systems;

import cn.voicelab.common.Problem;
import cn.voicelab.control.*;
import org.springframework.stereotype.Service;

@Service
public class Connections {
    public Session open(Target target,Timeline timeline,String instruction) {
        var cfg=target.config();
        var settings=new TurnController.Settings(cfg.silenceMs(),cfg.interruptMs(),cfg.threshold(),cfg.latencyMs());
        if(target.kind().equals("CASCADE") && cfg.semantic())
            return new SemanticSession(new HttpSpeech(target,timeline),settings,timeline,instruction,cfg.prefetch());
        return switch(target.kind()){
            case "ECHO","WAV","CASCADE" -> new TurnController(settings,timeline,new HttpSpeech(target,timeline),instruction,target.kind().equals("WAV"));
            case "STREAM" -> new StreamSession(target,timeline,instruction);
            case "FISH" -> new Realtime(target,timeline,instruction);
            default -> throw new Problem("该接入方式不能作为内置话轮处理器");
        };
    }

    public void probe(Target target) {
        if(target.kind().equals("FISH")) Realtime.probe(target);
    }
}
