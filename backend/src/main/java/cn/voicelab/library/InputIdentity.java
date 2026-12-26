package cn.voicelab.library;

import cn.voicelab.common.Json;
import java.util.List;
import java.util.Objects;

/** 预览和已采报告共用同一口径。题目指纹、参考答案和重复次数均不进入实际输入键。 */
public final class InputIdentity {
    private InputIdentity() {}

    public static String wire(Sample.Spec spec,String route){
        return "DIRECT".equals(route)?"pcm":
                "PCMA".equals(route)||"pcma".equals(spec.wire())?"pcma":"pcmu";
    }

    public static boolean sendsInstruction(String engine){
        return switch(Objects.toString(engine,"")){
            case "STREAM","CASCADE","FISH"->true;
            default->false;
        };
    }

    public static String key(Sample.Spec spec,String mode,String route,String engine){
        String instruction=sendsInstruction(engine)?Objects.toString(spec.instruction(),""):"";
        int interval=switch(mode){
            case "MULTI"->Math.max(320,spec.afterMs());
            case "BARGE","BACKCHANNEL"->spec.afterMs();
            default->0;
        };
        return Json.digest(List.of(spec.clips(),mode,interval,instruction,wire(spec,route)));
    }
}
