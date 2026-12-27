package cn.voicelab.systems;

import java.math.BigDecimal;
import java.util.List;

public record Target(String id,String name,String revision,String kind,Config config,boolean enabled) {
    public record Config(String asr, String answer, String tts, String model, String voice, String keyRef,
                         int silenceMs, int interruptMs, int threshold, int latencyMs, BigDecimal reserve,boolean semantic,boolean prefetch) {
        public Config(String asr,String answer,String tts,String model,String voice,String keyRef,
                      int silenceMs,int interruptMs,int threshold,int latencyMs,BigDecimal reserve){
            this(asr,answer,tts,model,voice,keyRef,silenceMs,interruptMs,threshold,latencyMs,reserve,false,false);
        }
    }
    public boolean localAsr(){return "LOCAL_ASR".equals(kind);}
    // 这三个入口在回环地址之后仍有外部计费。旧任务的名称和判据保持原样。
    public boolean gptCascade(){return "CASCADE".equals(kind)&&LocalCascade.matches(config);}
    public boolean gptPhone(){return "STREAM".equals(kind)&&"tcp://127.0.0.1:21675".equals(config.answer());}
    public boolean gptLive(){return "STREAM".equals(kind)&&"tcp://127.0.0.1:21676".equals(config.answer());}
    public boolean needsGptConfirmation(){return gptCascade()||gptPhone()||gptLive();}
    public boolean external() { return !kind.equals("ECHO") && !kind.equals("DEMO") && !localAsr(); }
    // R3 的授权与固定任务及样本指纹绑定，麦克风实验没有这两项凭据。
    public boolean interactive() { return !gptPhone() && !gptLive() && !kind.equals("WAV") && !kind.equals("SIP") && !kind.equals("DEMO") && !localAsr(); }
    public boolean supports(String mode) {
        if (kind.equals("DEMO")) return mode.equals("DEMO");
        if (mode.equals("DEMO")) return false;
        if (mode.equals("LIVE")) return interactive();
        if (kind.equals("WAV")||localAsr()) return mode.equals("SINGLE");
        return true;
    }

    public List<String> modes() {
        return List.of("SINGLE","MULTI","BARGE","BACKCHANNEL","HOLD","LIVE").stream().filter(this::supports).toList();
    }

    public static Target demo(String id) {
        String revision = switch(id) {
            case "demo-base" -> "基线";
            case "demo-change" -> "候选版";
            case "demo-repair" -> "修订版";
            default -> throw new cn.voicelab.common.Problem("示例配置不存在");
        };
        return new Target(id,"离线示例",revision,"DEMO",new Config("","","","","","",400,100,200,0,BigDecimal.ZERO),true);
    }
}
