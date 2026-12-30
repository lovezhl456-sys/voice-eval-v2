package cn.voicelab.web.probe;

import cn.voicelab.web.Access;
import cn.voicelab.regression.probe.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.Map;
import org.springframework.web.bind.annotation.*;
import static cn.voicelab.regression.probe.ProbePlans.*;

@RestController
@RequestMapping("/api/probes/plans")
public class ProbePlanApi extends ProbeEndpoint {
    private final ProbePlans plans;
    private final ProbeLog logs;
    public ProbePlanApi(Access access,ProbePlans plans,ProbeLog logs){super(access);this.plans=plans;this.logs=logs;}
    @GetMapping public Object list(){return plans.list();}
    public record Local(String zone,String local){}
    @PostMapping("/instant") public Object instant(@RequestBody JsonNode input){
        var item=body(input,Local.class);
        return Map.of("ms",ProbeCalendar.once(item.zone(),item.local()));
    }
    @PostMapping("/preview") public Object preview(@RequestBody JsonNode input){return plans.preview(body(input,Edit.class));}
    @PostMapping public Object save(@RequestBody JsonNode input){return plans.save(body(input,Edit.class));}
    @PostMapping("/{id}/enable") public Object enable(@PathVariable String id,@RequestBody JsonNode input){
        return plans.enable(id,body(input,Control.class));
    }
    @PostMapping("/{id}/pause") public Object pause(@PathVariable String id,@RequestBody JsonNode input){
        return plans.pause(id,body(input,Control.class),false);
    }
    @PostMapping("/{id}/terminate") public Object terminate(@PathVariable String id,@RequestBody JsonNode input){
        return plans.pause(id,body(input,Control.class),true);
    }
    @GetMapping("/{id}/triggers") public Object log(@PathVariable String id,@RequestParam(defaultValue="0") int offset){
        return logs.read(id,offset);
    }
}
