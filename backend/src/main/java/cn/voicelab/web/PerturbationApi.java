package cn.voicelab.web;

import cn.voicelab.common.Problem;
import cn.voicelab.lab.perturbation.Perturbation;
import cn.voicelab.lab.perturbation.Probe.*;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import static cn.voicelab.common.Problem.require;

/** 管理员本机试听。只接受列明的参数，拒绝类型强制转换、隐藏干扰或客户端提交的成绩。 */
@RestController
@RequestMapping("/api/perturbation")
public final class PerturbationApi {
    private final Access access;
    private final Perturbation probe;
    public PerturbationApi(Access access,Perturbation probe){this.access=access;this.probe=probe;}

    @ModelAttribute public void permission(HttpServletRequest request){access.requireAdmin(request);}

    @GetMapping("/sources") public List<Source> sources(){return probe.sources();}

    @PostMapping("/preview") public Result preview(@RequestBody JsonNode body){
        return probe.preview(input(body));
    }

    @PostMapping("/audio") public Map<String,byte[]> audio(@RequestBody JsonNode body){
        require(body.size()==4&&body.path("changed").isBoolean(),"请指定原声或受扰条件");
        return Map.of("wav",probe.audio(input(body.path("input")),text(body,"stamp"),
                text(body,"sample"),body.path("changed").booleanValue()));
    }

    @PostMapping("/save") public Map<String,String> save(@RequestBody JsonNode body){
        String request=text(body,"requestId");
        require(body.size()==3&&request.matches("[a-zA-Z0-9_-]{12,80}"),"请求号无效，请重新预览");
        return Map.of("id",probe.save(input(body.path("input")),text(body,"stamp"),request));
    }

    private static String text(JsonNode body,String key){
        require(body.path(key).isTextual(),"缺少试验参数或类型不符");
        return body.path(key).textValue();
    }

    static Input input(JsonNode node){
        require(node.isObject()&&node.size()==6&&node.path("samples").isArray()&&node.path("samples").size()<=8
                &&node.path("authorized").isBoolean()&&node.path("seed").isInt()
                &&node.path("level").isInt()&&node.path("rate").isInt(),"请核对选题、授权及整数参数");
        var samples=new ArrayList<String>();
        for(var sample:node.path("samples")){
            require(sample.isTextual(),"录音编号类型不符");
            samples.add(sample.textValue());
        }
        Kind kind;
        try{kind=Kind.valueOf(text(node,"kind"));}
        catch(IllegalArgumentException unknown){throw new Problem("请选择加噪、帧缺失或 PCMU 回环");}
        return new Input(samples,kind,node.path("seed").intValue(),node.path("rate").intValue(),
                node.path("level").intValue(),node.path("authorized").booleanValue());
    }
}
