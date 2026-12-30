package cn.voicelab.web.probe;

import cn.voicelab.common.*;
import cn.voicelab.web.Access;
import com.fasterxml.jackson.databind.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.ModelAttribute;

/** 所有拨测读取、音频与写请求经过同一管理授权，整数不接受隐式截断。 */
abstract class ProbeEndpoint {
    private final Access access;
    private static final ObjectMapper JSON=Json.MAPPER.copy().disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT)
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES);
    ProbeEndpoint(Access access){this.access=access;}
    @ModelAttribute public void authorize(HttpServletRequest request){access.requireAdmin(request);}
    static <T> T body(JsonNode input,Class<T> type){
        if(input==null||!input.isObject())throw new Problem("请检查请求内容");
        try{return JSON.treeToValue(input,type);}
        catch(Exception e){
            String field=e instanceof JsonMappingException ex?ex.getPath().stream().map(JsonMappingException.Reference::getFieldName)
                    .filter(java.util.Objects::nonNull).reduce((a,b)->b).orElse(""):"";
            throw new Problem(switch(field){
                case "port"->"端口须为 1–65535 的整数";
                case "gapMs","tailMs"->"停顿和留听须为 20 毫秒的非负整数倍";
                default->"请检查字段类型，数字须为整数且不能包含额外指令";
            });
        }
    }
    static ResponseEntity<ByteArrayResource> wav(byte[] bytes){
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("audio/wav")).body(new ByteArrayResource(bytes));
    }
}
