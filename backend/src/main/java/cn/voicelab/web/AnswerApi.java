package cn.voicelab.web;

import cn.voicelab.answers.*;
import cn.voicelab.reports.Reports;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.*;

@RestController
@RequestMapping("/api/answers")
public final class AnswerApi {
    private final Access access;
    private final Reports reports;
    private final AnswerExamples examples;
    private final AnswerSources sources;
    private final AnswerTasks tasks;
    private final AnswerEngine engine;
    private final AnswerReviews reviews;
    public AnswerApi(Access access,AnswerSources sources,AnswerTasks tasks,AnswerEngine engine,AnswerReviews reviews,Reports reports,AnswerExamples examples){
        this.examples=examples;
        this.reports=reports;
        this.access=access;this.sources=sources;this.tasks=tasks;this.engine=engine;this.reviews=reviews;
    }
    @ModelAttribute public void admin(HttpServletRequest request){access.requireAdmin(request);}
    @GetMapping("/batch/{id}") public Object batch(@PathVariable String id,@RequestParam(defaultValue="B") String candidate){
        return reports.answers(id,candidate);
    }
    @GetMapping("/available") public Object available(){
        var local=engine.available();
        return Map.of("speech",local.speech(),"judge",local.judge(),"examples",examples.enabled());
    }
    @GetMapping("/examples") public Object examples(){return examples.index();}
    @GetMapping("/examples/audio/{key}") public ResponseEntity<ByteArrayResource> audio(@PathVariable String key){
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("audio/wav")).body(new ByteArrayResource(examples.audio(key)));
    }
    @PostMapping("/scan") public Object scan(@RequestBody List<String> ids){return sources.scan(ids);}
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
