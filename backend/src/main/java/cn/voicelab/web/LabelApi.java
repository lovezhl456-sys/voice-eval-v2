package cn.voicelab.web;
import cn.voicelab.labeling.Labels;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;

@RestController
@RequestMapping("/api/labels")
public class LabelApi {
    private final Labels labels;
    private final Access access;
    public LabelApi(Labels labels,Access access){this.labels=labels;this.access=access;}
    @ModelAttribute public void admin(HttpServletRequest r){access.requireAdmin(r);}
    @GetMapping public Object list(){return labels.list();}
    @GetMapping("/{id}") public Object read(@PathVariable String id,@RequestParam(defaultValue="0")int version){
        return labels.read(id,version);
    }
    @PostMapping public Object create(@RequestBody Labels.Import input){return labels.create(input);}
    @PostMapping("/{id}") public Object edit(@PathVariable String id,@RequestBody Labels.Edit edit){return labels.edit(id,edit);}
    @PostMapping("/{id}/export") public ResponseEntity<byte[]> export(@PathVariable String id,@RequestParam int version)throws IOException{
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/zip")).body(labels.export(id,version));
    }
}
