package cn.voicelab.web;
import cn.voicelab.labeling.*;
import cn.voicelab.labeling.queue.LabelWork;
import cn.voicelab.reports.RecognitionReview;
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
    private final LabelWork work;
    private final MomentComparison comparison;
    private final Access access;
    private final LabelTasks tasks;
    private final LabelReview review;
    private final LabelCases cases;
    private final LabelSources sources;
    private final BatchCases batch;
    private final MaterialLabels materials;
    private final TurnGuide guide;
    private final RecognitionReview recognition;
    private final MaterialReferences references;
    private final PrelabelEffects effects;
    public LabelApi(Labels labels,Access access,LabelTasks tasks,LabelReview review,LabelCases cases,LabelSources sources,
                    BatchCases batch,MaterialLabels materials,TurnGuide guide,RecognitionReview recognition,MaterialReferences references,
                    PrelabelEffects effects,LabelWork work,MomentComparison comparison){
        this.work=work;this.comparison=comparison;
        this.effects=effects;
        this.references=references;
        this.recognition=recognition;
        this.guide=guide;
        this.materials=materials;
        this.batch=batch;
        this.labels=labels;this.access=access;this.tasks=tasks;this.review=review;this.cases=cases;this.sources=sources;
    }
    @ModelAttribute public void admin(HttpServletRequest r){access.requireAdmin(r);}
    @GetMapping("/work") public Object work(){return labels.work();}
    @GetMapping("/ranges") public Object ranges(){return work.ranges();}
    @PostMapping("/moments/compare") public Object compare(@RequestBody List<LabelTasks.Entry> entries){
        return comparison.compare(entries);
    }
    @GetMapping("/inbox") public Object inbox(){return labels.inbox();}
    @GetMapping public Object list(){return labels.list();}
    @GetMapping("/prelabel/effect") public Object effect(@RequestParam(defaultValue="")String task){return effects.read(task);}
    @PostMapping("/recognition/review") public Object recognition(@RequestBody List<String> ids){
        return recognition.review(ids);
    }
    @GetMapping("/{id}/moments") public Object moments(@PathVariable String id,@RequestParam int version,
                                                             @RequestParam(defaultValue="INTERACTION") String focus){
        return guide.screen(id,version,focus);
    }
    @PostMapping("/{id}/moments") public Object confirm(@PathVariable String id,@RequestBody TurnGuide.Confirm input){
        return guide.confirm(id,input);
    }
    @GetMapping("/{id}") public Object read(@PathVariable String id,@RequestParam(defaultValue="0")int version){
        return labels.read(id,version);
    }
    @PostMapping public Object create(@RequestBody Labels.Import input){return labels.create(input);}
    @PostMapping("/{id}") public Object edit(@PathVariable String id,@RequestBody Labels.Edit edit){return labels.edit(id,edit);}
    @PostMapping("/{id}/profile") public Object profile(@PathVariable String id,@RequestBody Labels.Profile body){return labels.profile(id,body);}
    @GetMapping("/prelabel") public Object overview(@RequestParam(defaultValue="false") boolean capabilities,
            @RequestParam(defaultValue="false") boolean compact){
        return capabilities?tasks.capabilities():tasks.overview(compact);
    }
    @PostMapping("/prelabel/watch") public Object watch(@RequestBody List<String> ids){return tasks.watch(ids);}
    @PostMapping("/prelabel/control") public Object controlGroup(@RequestBody LabelTasks.GroupControl command){
        return tasks.controlGroup(command);
    }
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
    @GetMapping("/materials/voices") public Object voices(@RequestParam String seed){return materials.voices(seed);}
    @PostMapping("/materials/preview") public Object materialsPreview(@RequestBody List<String> ids){return materials.preview(ids);}
    @PostMapping("/materials") public Object materials(@RequestBody MaterialLabels.Import input){return materials.create(input);}
    @PostMapping("/materials/references/preview") public Object compareOriginals(@RequestBody List<LabelTasks.Entry> items){
        return references.preview(items);
    }
    @PostMapping("/materials/references") public Object useOriginal(@RequestBody MaterialReferences.Choice input){
        return references.save(input);
    }
    @PostMapping("/batch-cases/preview") public Object batchPreview(@RequestBody BatchCases.Query query){
        return batch.preview(query);
    }
    @PostMapping("/batch-cases/follow-up") public Object followUp(@RequestBody List<BatchCases.Waiting> rows){
        return batch.followUp(rows);
    }
    @PostMapping("/batch-cases/capture") public Object capture(@RequestBody List<BatchCases.Waiting> rows){
        return batch.capture(rows);
    }
    @PostMapping("/batch-cases") public Object batchSave(@RequestBody List<BatchCases.Selection> selections){
        return batch.save(selections);
    }
    @PostMapping("/{id}/cases/preview") public Object preview(@PathVariable String id,@RequestBody LabelCases.Request input){
        return cases.preview(id,input);
    }
    @GetMapping("/{id}/cases/defaults") public Object defaults(@PathVariable String id,@RequestParam int version,
            @RequestParam int index,@RequestParam String purpose){
        return cases.defaults(id,version,index,purpose);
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
