package cn.voicelab.replay.engine;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Json;
import cn.voicelab.replay.model.Signals;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import static cn.voicelab.replay.model.Scene.*;

/** 工程输入到原接入协议的唯一映射；合成源与离线模式共享，不接收任意报文或目标地址。 */
public final class Wire {
    private Wire(){}
    public record Message(Delivery delivery,JsonNode body,short[] normalized){}
    public static List<Message> prepare(Protocol protocol,List<Delivery> items){
        var messages=new ArrayList<Message>(items.size());
        for(var delivery:items){
            var e=delivery.event();
            var id=e.generation()==0?"":"g"+e.generation();
            var samples=e.packet()?Signals.pcm(e,protocol):null;
            boolean queue=protocol==Protocol.QUEUE;
            String payload=e.kind()==Kind.BAD_AUDIO?"AQ==":samples==null||queue?"":Base64.getEncoder().encodeToString(Audio.raw(samples));
            Object value=switch(protocol){
                case STREAM -> switch(e.kind()){
                    case START -> Map.of("type","start","id",id);
                    case AUDIO,BAD_AUDIO -> Map.of("type","audio.delta","pcm",payload,"id",id);
                    case CANCEL,DONE,REPLACE -> Map.of("type",e.kind().name().toLowerCase(Locale.ROOT),"id",id);
                    default -> null;
                };
                case FISH -> switch(e.kind()){
                    case START -> Map.of("type","response.created","response",Map.of("id",id));
                    case DONE -> Map.of("type","response.done","response",Map.of("id",id,"status","completed"));
                    case AUDIO,BAD_AUDIO -> Map.of("type",e.alias()?"response.audio.delta":"response.output_audio.delta","response_id",id,"delta",payload);
                    case CANCEL -> Map.of("type","response.cancelled","response_id",id);
                    case CLEAR -> Map.of("type","output_audio_buffer.cleared","response_id",id);
                    default -> null;
                };
                case QUEUE -> Map.of("type",e.kind().name(),"id",id);
            };
            messages.add(new Message(delivery,value==null?null:Json.MAPPER.valueToTree(value),queue?samples:null));
        }
        return List.copyOf(messages);
    }
}
