package cn.voicelab.systems.probe;

import cn.voicelab.common.*;
import cn.voicelab.library.probe.FrameTable;
import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

/** 可选的本机设计适配器。仅交付文字和固定停顿，绝不接收目标、素材标识或调度命令。 */
@Service
public class ProbeStudio {
    public record Prompt(String goal,boolean consent) {}
    public record Line(String text,int gapMs) {}
    public record Suggestion(String title,List<Line> steps,String observation) {}
    public record Speech(String text,String voice,double speed,boolean consent) {}
    private final String endpoint;
    private final HttpClient client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3))
            .followRedirects(HttpClient.Redirect.NEVER).build();
    private static final Pattern DYNAMIC=Pattern.compile(
      "(?i)sips?:|https?://|(?:[0-9]{1,3}\\.){3}[0-9]{1,3}|(?:立即|马上|自动|开始|现在)?(?:拨号|外拨|拨打|启用计划|发起呼叫)|"+
      "(?:等待?|听到|根据|直到|如果|当).{0,24}(?:对方|对端|回答|回应|回复|回答完|结束后|说完|听到|再说)|"+
      "(?:对方|对端).{0,12}(?:说完|回答后|回应后)|\\b(?:dial|execute|goto|wait until|if answered)\\b");
    public ProbeStudio(@Value("${voice.probe.studio:}") String endpoint){
        this.endpoint=endpoint.strip();
        if(enabled()){
            require(this.endpoint.matches("http://127\\.0\\.0\\.1:[0-9]{4,5}(/[-a-zA-Z0-9_]+)*"),"设计服务只支持已配置的本机回环地址");
            int port=URI.create(this.endpoint).getPort();
            require(port>=1024&&port<=65535,"设计服务端口无效");
        }
    }
    public boolean enabled(){return !endpoint.isBlank();}
    private byte[] request(String path,Object data,int max){
        require(enabled(),"尚未配置本机起草与合成服务，可手工编辑或上传已有录音");
        try{
            var req=HttpRequest.newBuilder(URI.create(endpoint+path)).timeout(Duration.ofSeconds(40))
                .header("Content-Type","application/json").POST(HttpRequest.BodyPublishers.ofString(Json.write(data))).build();
            var res=client.send(req,HttpResponse.BodyHandlers.ofInputStream());
            try(var stream=res.body()){
                require(res.statusCode()==200,"设计服务未完成请求，HTTP "+res.statusCode()+"，当前草稿已保留");
                byte[] bytes=stream.readNBytes(max+1);
                require(bytes.length<=max,"服务返回内容过大");
                return bytes;
            }
        }catch(Problem p){throw p;}
        catch(Exception e){
            if(e instanceof InterruptedException)Thread.currentThread().interrupt();
            throw new Problem(502,"设计服务不可用，当前草稿已保留");
        }
    }
    static void safe(String text){
        require(!DYNAMIC.matcher(text).find(),"请移除动态条件、地址或拨号指令。改用明确停顿（如 2000 毫秒）或分成两版固定流程");
    }
    static void fields(JsonNode n,Set<String> allowed){
        require(n!=null&&n.isObject(),"起草结果格式无效");
        n.fieldNames().forEachRemaining(k->require(allowed.contains(k),"起草结果含未允许的目标、指令或额外字段"));
    }
    static String text(JsonNode node,int max){
        require(node.isTextual(),"起草结果缺少文字");
        String value=Problem.label(node.textValue(),max,"起草文字");safe(value);return value;
    }
    public static Suggestion validate(JsonNode result){
        fields(result,Set.of("title","steps","observation"));
        var lines=result.path("steps");
        require(lines.isArray()&&!lines.isEmpty()&&lines.size()<=32,"起草结果应包含 1 至 32 段");
        var steps=new ArrayList<Line>();
        for(var item:lines){
            fields(item,Set.of("text","gapMs"));
            var gap=item.path("gapMs");
            require(gap.isIntegralNumber()&&gap.canConvertToInt(),"建议停顿须用整数毫秒");
            FrameTable.silence(gap.intValue(),"建议停顿");
            steps.add(new Line(text(item.path("text"),500),gap.intValue()));
        }
        return new Suggestion(text(result.path("title"),150),List.copyOf(steps),
            !result.has("observation")||"".equals(result.path("observation").textValue())?"":text(result.path("observation"),500));
    }
    public Suggestion draft(Prompt input){
        require(input.consent(),"请确认本次起草的提交范围");
        String goal=Problem.label(input.goal(),800,"起草描述");safe(goal);
        return validate(Json.parse(new String(request("/draft",Map.of("goal",goal,"frameMs",20),65536),StandardCharsets.UTF_8)));
    }
    public byte[] speech(Speech input){
        require(input.consent(),"请确认本次合成与使用授权");
        String voice=Problem.label(input.voice(),60,"音色");
        require(input.speed()>=.5&&input.speed()<=2,"语速范围为 0.5 至 2");
        return request("/speech",Map.of("text",Problem.label(input.text(),500,"文案"),"voice",voice,"speed",input.speed()),16*1024*1024);
    }
}
