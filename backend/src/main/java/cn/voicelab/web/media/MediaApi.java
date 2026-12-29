package cn.voicelab.web.media;

import cn.voicelab.web.Access;
import cn.voicelab.replay.model.*;
import cn.voicelab.replay.engine.*;
import cn.voicelab.replay.store.*;
import cn.voicelab.replay.compare.*;
import cn.voicelab.common.Problem;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import static cn.voicelab.common.Problem.require;

@RestController
@RequestMapping("/api/media")
public final class MediaApi {
    private final Access access;
    private final Revisions revisions;
    private final Suites suites;
    private final RunStore runs;
    private final MediaJobs jobs;
    private final Comparisons comparisons;
    public MediaApi(Access access,Comparisons comparisons,Revisions revisions,Suites suites,RunStore runs,MediaJobs jobs){
        this.comparisons=comparisons;
        this.access=access;this.revisions=revisions;this.suites=suites;this.runs=runs;this.jobs=jobs;
    }
    @ModelAttribute public void admin(HttpServletRequest request){
        access.requireAdmin(request);
        if("POST".equals(request.getMethod())&&(request.getContentLengthLong()<0||request.getContentLengthLong()>1_600_000))
            throw new Problem(413,"请提交 1.6 MB 以内的完整请求");
    }
    @GetMapping("/info") public Map<String,Object> info(){
        return Map.of("build",BuildInfo.CURRENT,"capacity",Journal.CAPACITY,"maxFrames",Scenes.MAX_FRAMES,
                "maxEvents",Scenes.MAX_EVENTS,"version",Scenes.FORMAT,"rate",16000,"frame",320,
                "effects",Scene.Effect.values(),"events",Scene.Kind.values());
    }
    @GetMapping("/versions") public List<Revisions.Entry> versions(@RequestParam String kind,@RequestParam(defaultValue="0") int page){
        return revisions.list(kind,page);
    }
    @GetMapping("/library") public List<Revisions.Card> library(@RequestParam(defaultValue="0") int page,
            @RequestParam(defaultValue="") String protocol,@RequestParam(defaultValue="") String effect,
            @RequestParam(defaultValue="0") int revision,@RequestParam(defaultValue="") String outcome){
        return revisions.catalogue(page,protocol,effect,revision,outcome);
    }
    @GetMapping("/scenes/{id}") public Revisions.Version scene(@PathVariable String id){return revisions.get(id,"SCENE");}
    @PostMapping("/preview") public Scene.Plan preview(@RequestBody JsonNode scene){return Scenes.plan(Scenes.parse(scene));}
    @PostMapping("/scenes") public Revisions.Entry save(@RequestBody Revisions.Change change){return revisions.save(change);}
    @PostMapping("/derive") public Revisions.Entry derive(@RequestBody Suites.Derive data){return suites.derive(data);}
    @PostMapping("/import") public Scene load(@RequestBody JsonNode file){
        require(file.isObject()&&"voice-synthetic".equals(file.path("format").asText()),"需要合成场景文件，诊断或录音不能作为完整输入");
        require(file.size()==4&&file.path("version").isInt()&&file.path("version").intValue()==1,"不支持此导入版本或存在额外字段");
        var scene=Scenes.parse(file.path("scene"));
        Scenes.plan(scene);
        require(cn.voicelab.common.Json.digest(scene).equals(file.path("digest").asText()),"场景内容缺失或与文件摘要不一致");
        return scene;
    }
    @PostMapping("/suites") public Revisions.Entry freeze(@RequestBody Suites.Save data){return suites.freeze(data);}
    @GetMapping("/suites/{id}") public Revisions.Version suite(@PathVariable String id){
        suites.get(id);return revisions.get(id,"SUITE");
    }
    @GetMapping("/jobs") public List<RunStore.Batch> history(@RequestParam(defaultValue="0") int page){return runs.history(page);}
    @GetMapping("/runs") public List<RunStore.Entry> recent(@RequestParam(defaultValue="0") int page,
            @RequestParam(defaultValue="") String scene){return runs.recent(page,scene);}
    @PostMapping("/jobs") public RunStore.Batch queue(@RequestBody MediaJobs.Request data){return jobs.enqueue(data);}
    @PostMapping("/jobs/{id}/stop") public RunStore.Batch stop(@PathVariable String id){return jobs.cancel(id);}
    @GetMapping("/jobs/{id}") public RunStore.Page page(@PathVariable String id){return runs.page(id);}
    @GetMapping("/runs/{id}") public RunStore.Entry one(@PathVariable String id){return runs.one(id);}
    @GetMapping("/runs/{id}/review") public RunStore.Review review(@PathVariable String id){return runs.review(id);}
    @GetMapping("/runs/{id}/access") public RunStore.Access availability(@PathVariable String id){return runs.access(id);}
    @GetMapping("/runs/{id}/detail") public Trial.Detail detail(@PathVariable String id){return runs.detail(id);}
    @GetMapping("/runs/{id}/cursor") public Checkpoints.Cursor cursor(@PathVariable String id,@RequestParam int step){
        return Checkpoints.at(runs.detail(id),step);
    }
    @GetMapping(value="/runs/{id}/track",produces="audio/wav") public byte[] track(
            @PathVariable String id,@RequestParam String channel,
            @RequestParam(defaultValue="0") int from,@RequestParam(defaultValue="0") int until){
        return runs.wav(id,channel,from,until);
    }
    @GetMapping("/compare") public TrialDiff compare(@RequestParam String left,@RequestParam String right){
        return comparisons.compare(left,right);
    }
    @PostMapping("/comparisons") public Comparisons.Item savePair(@RequestBody Comparisons.Pair pair){
        return comparisons.create(pair);
    }
    @GetMapping("/comparisons") public List<Comparisons.Item> pairs(@RequestParam(defaultValue="0") int page){
        return comparisons.list(page,"");
    }
}
