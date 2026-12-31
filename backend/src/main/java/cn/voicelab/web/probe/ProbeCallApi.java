package cn.voicelab.web.probe;

import cn.voicelab.web.Access;
import cn.voicelab.jobs.probe.*;
import cn.voicelab.reports.probe.ProbeRecords;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.Map;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/probes")
public class ProbeCallApi extends ProbeEndpoint {
    private final ProbeRequests requests;
    private final ProbeRecords records;
    private final ProbeTracks tracks;
    public ProbeCallApi(Access access,ProbeRequests requests,ProbeRecords records,ProbeTracks tracks){
        super(access);this.requests=requests;this.records=records;this.tracks=tracks;
    }
    @PostMapping("/preflight") public Object preview(@RequestBody JsonNode input){
        return requests.preview(body(input,ProbeRequests.Order.class));
    }
    @PostMapping("/requests") @ResponseStatus(HttpStatus.ACCEPTED)
    public Object submit(@RequestBody JsonNode input){return requests.submit(body(input,ProbeRequests.Confirm.class));}
    @GetMapping("/requests") public Object recent(@RequestParam(required=false) String key){
        return key==null?requests.recent():requests.byKey(key);
    }
    @GetMapping("/requests/{id}") public Object ticket(@PathVariable String id){return requests.get(id);}
    @PostMapping("/requests/{id}/stop") public Object stop(@PathVariable String id){return requests.stop(id);}
    @GetMapping("/calls") public Object calls(@RequestParam Map<String,String> input){return records.search(input);}
    @GetMapping("/calls/window") public Object window(@RequestParam Map<String,String> input){return records.window(input);}
    @GetMapping("/calls/upper") public Object upper(){return Map.of("upper",records.upper());}
    @GetMapping("/calls/export") public Object export(@RequestParam Map<String,String> input){return records.download(input);}
    @GetMapping("/calls/{id}") public Object call(@PathVariable String id){
        tracks.checkOnOpen(id);
        return records.detail(id);
    }
    @GetMapping("/calls/{id}/stamp") public Object stamp(@PathVariable String id){
        return Map.of("updatedMs",records.stamp(id));
    }
    @GetMapping("/calls/{id}/events") public Object events(@PathVariable String id,@RequestParam(defaultValue="0") int after){
        return records.events(id,after);
    }
    @GetMapping("/calls/{id}/tracks/{role}") public ResponseEntity<ByteArrayResource> track(
            @PathVariable String id,@PathVariable String role){return wav(tracks.audio(id,role));}
    @PostMapping("/calls/{id}/rebuild") public Object rebuild(@PathVariable String id){return tracks.rebuild(id);}
}
