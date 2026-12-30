package cn.voicelab.web.probe;

import cn.voicelab.web.Access;
import cn.voicelab.library.probe.ProbeClips;
import cn.voicelab.systems.probe.ProbeStudio;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/probes/flows")
public class ProbeStudioApi extends ProbeEndpoint {
    private final ProbeStudio studio;
    private final ProbeClips clips;
    public ProbeStudioApi(Access access,ProbeStudio studio,ProbeClips clips){
        super(access);this.studio=studio;this.clips=clips;
    }
    @GetMapping("/studio") public Object status(){return Map.of("enabled",studio.enabled());}
    @PostMapping("/draft") public Object draft(@RequestBody JsonNode input){
        return studio.draft(body(input,ProbeStudio.Prompt.class));
    }
    @PostMapping("/synthesize") public Object speech(@RequestBody JsonNode input){
        var s=body(input,ProbeStudio.Speech.class);
        byte[] wav=studio.speech(s);
        return clips.add(s.text().substring(0,Math.min(s.text().length(),60)),s.text(),
                "设计合成 · "+s.voice()+" · "+s.speed()+"×",wav);
    }
}
