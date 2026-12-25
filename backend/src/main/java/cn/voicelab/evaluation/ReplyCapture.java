package cn.voicelab.evaluation;

import cn.voicelab.common.Json;
import cn.voicelab.library.Sample;
import com.fasterxml.jackson.databind.JsonNode;
import static cn.voicelab.audio.Audio.FRAME_MS;

// 新建用例可明确延长助手轨。原窗口里已起声，或有尚未播出的回答时继续。时序判断仍在原窗口内。
public final class ReplyCapture {
    private ReplyCapture(){}
    static final int AFTER_MS=20000, SILENCE_MS=1200;
    public static boolean enabled(Sample sample){
        var rule=sample.spec().rule();
        return "USER".equals(sample.source())&&"SINGLE".equals(sample.mode())&&rule!=null&&!rule.isBlank()
                &&enabled(Json.parse(rule).path("labelEvent"));
    }
    static boolean enabled(JsonNode event){
        String action=event.path("action").asText();
        return event.path("v").asInt()==1&&event.path("captureReply").asBoolean()
                &&("REPLY".equals(action)||"WAIT".equals(action)&&event.path("requireReply").asBoolean());
    }
    enum End {
        SILENT("停止采集时仍未检出有效声音"),
        SETTLED("播报已结束，尾部已留足 1.2 秒静音"),
        LIMIT("到达选区后 20 秒的收音上限，请复听末尾");
        final String note;
        End(String note){this.note=note;}
    }
    static End end(int ms,int clipEnd,int last,boolean busy,boolean pending){
        if(last<0&&(!pending||!busy))return End.SILENT;
        if(last>=0&&!busy&&ms-last>=SILENCE_MS)return End.SETTLED;
        if(ms+FRAME_MS>=clipEnd+AFTER_MS)return End.LIMIT;
        return null;
    }
}
