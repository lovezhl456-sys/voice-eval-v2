package cn.voicelab.web.probe;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Problem;
import cn.voicelab.web.Access;
import cn.voicelab.systems.probe.*;
import cn.voicelab.jobs.probe.*;
import cn.voicelab.library.probe.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.util.Map;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/probes")
public class ProbeSetupApi extends ProbeEndpoint {
    private final ProbeRoutes routes;
    private final ProbePolicy policy;
    private final ProbeRequests jobs;
    private final ProbeClips clips;
    private final ProbeFlows flows;
    public ProbeSetupApi(Access access,ProbeRoutes routes,ProbePolicy policy,ProbeRequests jobs,ProbeClips clips,ProbeFlows flows){
        super(access);this.routes=routes;this.policy=policy;this.jobs=jobs;this.clips=clips;this.flows=flows;
    }
    @GetMapping("/lines") public Object lines(){
        return Map.of("line",routes.line(),"revision",routes.revision(),"options",routes.lines(),"switches",policy.switches());
    }
    @GetMapping("/targets") public Object targets(){return routes.list();}
    @PostMapping("/targets/parse") public Object parse(@RequestBody JsonNode input){return OutboundRoute.parse(input.path("uri").asText(""));}
    @PostMapping("/targets") public Object create(@RequestBody JsonNode input){return jobs.saveTarget(null,body(input,OutboundRoute.Fields.class));}
    @PostMapping("/targets/{id}/revisions") public Object edit(@PathVariable String id,@RequestBody JsonNode input){
        return jobs.saveTarget(id,body(input,OutboundRoute.Fields.class));
    }
    @GetMapping("/clips") public Object clips(){return clips.list();}
    @PostMapping("/clips") public Object upload(@RequestParam MultipartFile file,@RequestParam String title,
            @RequestParam(defaultValue="") String text,@RequestParam boolean rights)throws IOException{
        Problem.require(rights,"请先确认有权将此录音用于拨测与留档");
        return clips.add(title,text,"上传 WAV",file.getBytes());
    }
    @PostMapping("/clips/import") public Object reuse(@RequestBody JsonNode input){
        return clips.fromSample(body(input,ProbeClips.Import.class));
    }
    @GetMapping("/clips/{id}") public ResponseEntity<ByteArrayResource> clip(@PathVariable String id){
        return wav(Audio.wav(clips.read(id).samples()));
    }
    @GetMapping("/flows") public Object versions(){return flows.list();}
    @GetMapping("/flows/drafts") public Object drafts(){return flows.drafts();}
    @PostMapping("/flows/drafts") public Object save(@RequestBody JsonNode input){return flows.save(body(input,ProbeFlows.Saved.class));}
    @PostMapping("/flows/preview") public Object preview(@RequestBody JsonNode input){
        return flows.preview(body(input,FrameTable.Draft.class));
    }
    @PostMapping("/flows/listen") public ResponseEntity<ByteArrayResource> listen(@RequestBody JsonNode input){
        return wav(flows.listen(body(input,FrameTable.Draft.class)));
    }
    @PostMapping("/flows/publish") public Object publish(@RequestBody JsonNode input){
        return flows.publish(body(input,ProbeFlows.Publish.class));
    }
    @GetMapping("/flows/{id}/revisions/{rev}") public Object get(@PathVariable String id,@PathVariable int rev){
        return flows.get(id,rev);
    }
    @GetMapping("/flows/{id}/revisions/{rev}/audio") public ResponseEntity<ByteArrayResource> audio(
            @PathVariable String id,@PathVariable int rev){
        return wav(Audio.wav(flows.load(id,rev).pcm()));
    }
}
