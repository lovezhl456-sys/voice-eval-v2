package cn.voicelab.web;

import cn.voicelab.labeling.quality.*;
import cn.voicelab.labeling.DisputeReplay;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

// 独立盲审窗口仍需本机管理权限，个人入口只能选择席位，不额外授予数据访问权。
@RestController
@RequestMapping("/api/labels/quality")
public class QualityApi {
    private final Access access;
    private final ReviewRounds rounds;
    private final ReviewDesk desk;
    private final DisputeReplay rechecks;
    private final PolicyService policies;
    public QualityApi(Access access,ReviewRounds rounds,ReviewDesk desk,PolicyService policies,DisputeReplay rechecks){
        this.rechecks=rechecks;
        this.access=access;this.rounds=rounds;this.desk=desk;this.policies=policies;
    }
    @ModelAttribute public void admin(HttpServletRequest request){access.requireAdmin(request);}
    @GetMapping("/rounds") public Object rounds(){return rounds.list();}
    @PostMapping("/rounds") public Object create(@RequestBody ReviewRounds.Create body){return rounds.create(body);}
    @GetMapping("/rounds/{id}") public Object round(@PathVariable String id){return rounds.detail(id);}
    @PostMapping("/rounds/{id}/links") public Object seats(@PathVariable String id){return rounds.links(id);}
    @GetMapping("/session") public Object session(){return Map.of("csrf",access.token());}
    @PostMapping("/desk") public Object vote(@RequestBody ReviewDesk.Vote vote){return desk.desk(vote);}
    @GetMapping("/rechecks/{item}") public Object history(@PathVariable String item){return rechecks.list(item);}
    @PostMapping("/rechecks/{item}") public Object recheck(@PathVariable String item,@RequestBody DisputeReplay.Request request){
        return rechecks.start(item,request);
    }
    @PostMapping("/replay/{item}") public Object replay(@PathVariable String item){return desk.replay(item);}
    @PostMapping("/judge/{item}") public Object judge(@PathVariable String item,@RequestBody ReviewDesk.Judge decision){return desk.judge(item,decision);}
    @GetMapping("/advice/{item}") public Object advice(@PathVariable String item,@RequestParam String annotation){return rounds.handoff(item,annotation);}
    @GetMapping("/policies") public Object groups(){return policies.dashboard();}
    @PostMapping("/policies") public Object create(@RequestBody PolicyService.Create body){return policies.create(body);}
    @PostMapping("/policies/{id}") public Object control(@PathVariable String id,@RequestBody PolicyService.Action body){return policies.control(id,body);}
    @GetMapping("/picks") public Object picks(@RequestParam(defaultValue="") String annotation){return policies.effective(annotation);}
}
