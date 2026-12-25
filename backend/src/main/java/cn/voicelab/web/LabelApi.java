package cn.voicelab.web;
import cn.voicelab.labeling.*;
import org.springframework.web.multipart.MultipartFile;
import java.util.List;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import java.io.IOException;

@RestController
@RequestMapping("/api/labels")
public class LabelApi {
    private final Labels labels;
    private final Access access;
    private final LabelTasks tasks;
    private final LabelReview review;
    private final LabelCases cases;
    private final LabelSources sources;
    public LabelApi(Labels labels,Access access,LabelTasks tasks,LabelReview review,LabelCases cases,LabelSources sources){
        this.labels=labels;this.access=access;this.tasks=tasks;this.review=review;this.cases=cases;this.sources=sources;
    }
    @ModelAttribute public void admin(HttpServletRequest r){access.requireAdmin(r);}
    @GetMapping public Object list(){return labels.list();}
    @GetMapping("/{id}") public Object read(@PathVariable String id,@RequestParam(defaultValue="0")int version){
        return labels.read(id,version);
    }
    @PostMapping public Object create(@RequestBody Labels.Import input){return labels.create(input);}
    @PostMapping("/{id}") public Object edit(@PathVariable String id,@RequestBody Labels.Edit edit){return labels.edit(id,edit);}
    @PostMapping("/{id}/profile") public Object profile(@PathVariable String id,@RequestBody Labels.Profile body){return labels.profile(id,body);}
    @GetMapping("/prelabel") public Object overview(){return tasks.overview();}
    @PostMapping("/prelabel") public Object submit(@RequestBody LabelTasks.Submit cmd){return tasks.start(cmd);}
    @GetMapping("/{id}/prelabel") public Object history(@PathVariable String id){return tasks.history(id);}
    @GetMapping("/{id}/prelabel/{task}") public Object suggestions(@PathVariable String id,@PathVariable String task){
        return tasks.parts(id,task);
    }
    @PostMapping("/{id}/prelabel/{task}") public Object control(@PathVariable String id,@PathVariable String task,
            @RequestBody LabelTasks.Control body){return tasks.control(id,task,body);}
    @PostMapping("/{id}/boundary") public Object change(@PathVariable String id,@RequestBody LabelReview.Boundary body){
        return review.change(id,body);
    }
    @PostMapping("/tracks") public Object upload(@RequestParam String title,@RequestParam String name,
            @RequestParam String lang,@RequestParam String rights,@RequestParam String assignee,@RequestParam String split,
            @RequestParam(defaultValue="false") boolean allowed,@RequestParam MultipartFile customer,
            @RequestParam(defaultValue="") String quality,@RequestParam(defaultValue="") String scene,
            @RequestParam(defaultValue="") String speaker,
            @RequestParam(required=false) MultipartFile peer)throws IOException{
        return sources.upload(new Labels.Import(name,lang,split,rights,allowed,assignee,List.of(),quality,scene,speaker),title,
                customer.getBytes(),peer==null?null:peer.getBytes());
    }
    @GetMapping("/calls") public Object calls(@RequestParam(defaultValue="") String q){return sources.calls(q);}
    @PostMapping("/calls") public Object fromCall(@RequestBody LabelSources.FromCall body){return sources.fromCall(body);}
    @PostMapping("/{id}/cases/preview") public Object preview(@PathVariable String id,@RequestBody LabelCases.Request input){
        return cases.preview(id,input);
    }
    @PostMapping("/{id}/cases") public Object save(@PathVariable String id,@RequestBody LabelCases.Save input){
        return cases.save(id,input);
    }
    @GetMapping("/{id}/cases") public Object cases(@PathVariable String id){return cases.list(id);}
    @GetMapping("/by-sample/{sample}") public Object source(@PathVariable String sample){return cases.source(sample);}
    @PostMapping("/{id}/export") public ResponseEntity<byte[]> export(@PathVariable String id,@RequestParam int version)throws IOException{
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("application/zip")).body(labels.export(id,version));
    }
}
