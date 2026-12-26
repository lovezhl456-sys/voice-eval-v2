package cn.voicelab.web;

import cn.voicelab.answers.*;
import cn.voicelab.reports.Reports;
import cn.voicelab.common.Problem;
import static cn.voicelab.common.Problem.require;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.*;

@RestController
@RequestMapping("/api/answers")
public final class AnswerApi {
    private final Access access;
    private final AssistedIndex assisted;
    private final AnswerOverview overview;
    private final Reports reports;
    private final AnswerExamples examples;
    private final AnswerSources sources;
    private final AnswerTasks tasks;
    private final AnswerEngine engine;
    private final AnswerReviews reviews;
    public AnswerApi(Access access,AnswerSources sources,AnswerTasks tasks,AnswerEngine engine,AnswerReviews reviews,Reports reports,AnswerExamples examples,AssistedIndex assisted,AnswerOverview overview){
        this.overview=overview;
        this.assisted=assisted;
        this.examples=examples;
        this.reports=reports;
        this.access=access;this.sources=sources;this.tasks=tasks;this.engine=engine;this.reviews=reviews;
    }
    @ModelAttribute public void admin(HttpServletRequest request){access.requireAdmin(request);}
    @GetMapping("/batch/{id}") public Object batch(@PathVariable String id,@RequestParam(defaultValue="B") String candidate){
        return reports.answers(id,candidate);
    }
    @GetMapping("/assisted/{id}") public Map<String,AssistedIndex.Finding> assisted(
            @PathVariable String id, @RequestParam(defaultValue="B") String candidate){
        if(!assisted.enabled())return Map.of();
        var result=new LinkedHashMap<String,AssistedIndex.Finding>();
        for(var row:reports.answers(id,candidate).rows()){
            for(var take:new Reports.Take[]{row.a(),row.b()}){
                if(take!=null && "DONE".equals(take.status()))
                    assisted.match(take.id(),take.mixed()).ifPresent(value->result.put(take.id(),value));
            }
        }
        return result;
    }
    @GetMapping("/available") public Object available(){
        var local=engine.available();
        return Map.of("speech",local.speech(),"judge",local.judge(),"examples",examples.enabled());
    }
    @GetMapping("/examples") public Object examples(){return examples.index();}
    @GetMapping("/examples/audio/{key}") public ResponseEntity<ByteArrayResource> audio(@PathVariable String key){
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("audio/wav")).body(new ByteArrayResource(examples.audio(key)));
    }
    @PostMapping("/overview") public Object overview(@RequestBody List<String> ids){return overview.get(ids);}
    @PostMapping("/scan") public Object scan(@RequestBody List<String> ids){return overview.scan(ids);}
    public record Origin(String job,String slot,String run,String annotation){}
    @PostMapping("/origin") public Object origin(@RequestBody Origin input){
        require(input!=null&&input.job()!=null&&input.job().matches("[a-zA-Z0-9_-]{1,36}")
                &&input.run()!=null&&input.run().matches("[a-zA-Z0-9_-]{1,36}")
                &&input.slot()!=null&&input.slot().matches("[B-E]"),"请从回答复核打开原录音");
        var scan=sources.scan(List.of(input.run())).getFirst();
        var source=scan.source();
        require(scan.required()&&!scan.evidence().isBlank()&&source!=null&&source.id().equals(input.annotation()),
                "原标注与本次回答依据不一致，请从原报告重新选择");
        var index=reports.answers(input.job(),input.slot());
        for(var row:index.rows()){
            if(!scan.sample().equals(row.sample()))continue;
            for(var take:Arrays.asList(row.a(),row.b())){
                if(take==null||!take.id().equals(input.run()))continue;
                return Map.of("scan",scan,"take",take,"side",take==row.a()?"A":input.slot(),
                        "unique",sources.uniqueSource(scan),"history",reviews.status(List.of(input.run())));
            }
        }
        throw new Problem("所选批次中没有这通录音");
    }
    @PostMapping("/preview") public Object preview(@RequestBody AnswerTasks.Selection selection){return tasks.preview(selection);}
    @PostMapping("/start") public Object start(@RequestBody AnswerTasks.Submit request){return tasks.submit(request);}
    @PostMapping("/control") public Object control(@RequestBody AnswerTasks.Control request){
        return Map.of("changed",tasks.control(request));
    }
    @GetMapping("/recent") public Object recent(){return reviews.recent();}
    @PostMapping("/pulse") public Object pulse(@RequestBody List<String> tasks){return reviews.pulse(tasks);}
    @PostMapping("/status") public Object status(@RequestBody List<String> ids){return reviews.status(ids);}
    @PostMapping("/review") public Object review(@RequestBody AnswerReviews.Request request){
        return Map.of("version",reviews.review(request));
    }
}
