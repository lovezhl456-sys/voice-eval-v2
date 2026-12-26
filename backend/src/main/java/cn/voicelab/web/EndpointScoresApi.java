package cn.voicelab.web;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.nio.file.*;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import com.fasterxml.jackson.databind.DeserializationFeature;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;
import com.fasterxml.jackson.databind.JsonNode;
import static cn.voicelab.common.Problem.require;

/** 只读加载启动器固定的本机离线判停结果。页面不能指定路径或写入模型结果。 */
@RestController
@RequestMapping("/api/endpoint-scores")
public final class EndpointScoresApi {
    private final Access access;
    private final JsonNode pack;
    public EndpointScoresApi(Access access,@Value("${VOICE_EOT_FILE:}") String path,
                            @Value("${VOICE_EOT_HASH:}") String hash){
        this.access=access;
        pack=path.isBlank()?null:load(Path.of(path),hash);
    }

    private static JsonNode load(Path file,String hash){
        try{
            require(Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)&&Files.size(file)<=8_388_608,"判停文件无效");
            byte[] data=Files.readAllBytes(file);
            require(Json.hash(data).equals(hash),"判停离线文件与固定摘要不符");
            JsonNode p=Json.MAPPER.reader().with(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
                    .with(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY).readTree(data);
            require(p!=null&&p.size()==6&&p.path("version").isInt()&&p.path("version").asInt()==1
                    &&p.path("causal").isBoolean()&&p.path("causal").asBoolean()&&p.path("job").isTextual()
                    &&p.path("job").asText("").matches("[a-zA-Z0-9_-]{1,36}")&&p.path("rows").isArray()
                    &&!p.path("rows").isEmpty()&&p.path("detector").isTextual()
                    &&!p.path("detector").asText().isBlank()&&p.path("detector").asText().length()<=128
                    &&p.path("stepMs").isInt()&&Set.of(10,20,25,50,100).contains(p.path("stepMs").intValue()),"判停离线文件格式不符");
            final int step=p.path("stepMs").intValue();
            var seen=new HashSet<String>();
            for(var row:p.path("rows")){
                require(row.size()==4&&row.path("sample").isTextual()&&!row.path("sample").textValue().isBlank()
                        &&row.path("originMs").isInt()&&row.path("originMs").intValue()>=0
                        &&row.path("kind").asText("").matches("pause|end")&&row.path("frames").isArray(),"判停窗口格式不符");
                require(seen.add(row.path("sample").textValue()+"~"+row.path("kind").asText()),"判停窗口重复");
                int last=0,heard=0;
                for(var frame:row.path("frames")){
                    require(frame.isArray()&&frame.size()==3&&frame.get(0).isInt()&&frame.get(1).isInt()
                            &&frame.get(0).asInt()==last+step&&frame.get(1).asInt()>=heard
                            &&frame.get(1).asInt()<=frame.get(0).asInt()&&frame.get(2).isNumber()
                            &&frame.get(2).asDouble()>=0&&frame.get(2).asDouble()<=1,"判停帧不连续或包含未来信息");
                    last=frame.get(0).asInt();heard=frame.get(1).asInt();
                }
            }
            return p;
        }catch(IOException ex){throw new Problem("无法读取判停离线文件");}
    }

    @GetMapping("/{job}") public Map<String,JsonNode> read(HttpServletRequest request,@PathVariable String job){
        access.requireAdmin(request);
        return pack!=null&&pack.path("job").asText().equals(job)?Map.of("pack",pack):Map.of();
    }
}
