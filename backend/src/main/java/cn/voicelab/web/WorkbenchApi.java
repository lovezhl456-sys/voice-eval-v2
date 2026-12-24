package cn.voicelab.web;

import cn.voicelab.audio.AudioStore;
import cn.voicelab.reports.Reports;
import cn.voicelab.jobs.*;
import cn.voicelab.library.*;
import cn.voicelab.phone.Phones;
import cn.voicelab.systems.*;
import cn.voicelab.common.Problem;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.springframework.core.io.ByteArrayResource;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api")
public class WorkbenchApi {
    private final Library library;
    private final Suites suites;
    private final Targets targets;
    private final Planner planner;
    private final Jobs jobs;
    private final Reports reports;
    private final Phones phones;
    private final AudioStore audio;
    private final Access access;
    private final boolean bench;
    private final JdbcTemplate db;
    public WorkbenchApi(Library library,Suites suites,Targets targets,Planner planner,Jobs jobs,Reports reports,
                        Phones phones,AudioStore audio,Access access,JdbcTemplate db,@Value("${voice.benchmarks}") boolean bench){
        this.library=library;this.suites=suites;this.targets=targets;this.planner=planner;this.jobs=jobs;
        this.reports=reports;this.phones=phones;this.audio=audio;this.access=access;this.db=db;this.bench=bench;
    }

    @GetMapping("/health") public Object health(){
        return Map.of("status",db.queryForObject("SELECT 1",Integer.class)==1?"ok":"error","version","9.2.0");
    }

    @GetMapping("/bootstrap") public Object bootstrap(HttpServletRequest request,@RequestParam(defaultValue="false") boolean unified){
        var admin=access.admin(request);
        var list=library.all(bench);
        Map<String,Object> data=new LinkedHashMap<>();
        data.put("csrf",access.token()); data.put("admin",admin);
        data.put("samples",list);data.put("sets",suites.all(list,bench));
        data.put("targets",targets.list().stream().map(t->targets.view(t,admin)).toList());
        data.put("phone",phones.details());data.put("jobs",unified?jobs.summaries("ALL",0,300,admin):jobs.list());
        data.put("archives",db.queryForObject("SELECT COUNT(*) FROM vl_archive",Integer.class));
        return data;
    }

    @PostMapping("/samples") public Sample add(@RequestParam String title,@RequestParam String mode,
            @RequestParam(defaultValue="") String expected,@RequestParam(defaultValue="") String instruction,
            @RequestParam(defaultValue="") String expectations,
            @RequestParam(defaultValue="500") int afterMs,@RequestParam("files") List<MultipartFile> files) throws IOException {
        var bytes=new ArrayList<byte[]>();
        for(var f:files)bytes.add(f.getBytes());
        return library.upload(title,mode,expected,instruction,afterMs,bytes,expectations);
    }
    @GetMapping("/audio/{id}") public ResponseEntity<ByteArrayResource> audio(@PathVariable String id){
        return ResponseEntity.ok().contentType(MediaType.parseMediaType("audio/wav")).body(new ByteArrayResource(audio.file(id)));
    }
    @PostMapping("/sets") public Object set(@RequestBody Suites.Group group){return suites.create(group);}

    @PostMapping("/targets") public Object register(@RequestBody Targets.Input input,HttpServletRequest r) {
        access.requireAdmin(r);return targets.view(targets.register(input),true);
    }
    public record Enable(boolean enabled) {}
    @PostMapping("/targets/{id}/state") public Object enable(@PathVariable String id,@RequestBody Enable body,HttpServletRequest r){
        access.requireAdmin(r);return targets.view(targets.enable(id,body.enabled()),true);
    }
    @PostMapping("/preflight") public Object preview(@RequestBody Plan.Input input,HttpServletRequest request) {
        return planner.preview(input,false,access.admin(request));
    }
    @PostMapping("/jobs") @ResponseStatus(HttpStatus.ACCEPTED)
    public Plan.Ticket submit(@RequestBody Plan.Submit body,HttpServletRequest r){return jobs.submit(body,access.admin(r));}
    public record Demo(String basis,String requestId) {}
    @PostMapping("/demo") @ResponseStatus(HttpStatus.ACCEPTED)
    public Plan.Ticket demo(@RequestBody Demo body){return jobs.demo(body.basis(),body.requestId());}
    @GetMapping("/tasks") public Object tasks(HttpServletRequest request,@RequestParam(defaultValue="ALL") String scope,
            @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="41") int limit){
        return jobs.summaries(scope,offset,limit,access.admin(request));
    }
    public record Lookup(String requestId,boolean experiment){}
    @PostMapping("/tasks/lookup") public Object lookup(@RequestBody Lookup lookup,HttpServletRequest request){
        if(lookup.experiment())access.requireAdmin(request);
        Problem.require(lookup.requestId()!=null&&lookup.requestId().matches("[a-zA-Z0-9_-]{12,80}"),"无效的提交编号");
        var found=db.queryForList(lookup.experiment()?"SELECT id FROM vl_lab_job WHERE request_id=?":
                "SELECT id FROM vl_job WHERE request_id=?",String.class,lookup.requestId());
        return found.isEmpty()?Map.of():Map.of("id",found.get(0));
    }
    @GetMapping("/jobs") public Object list(){return jobs.list();}
    @GetMapping("/jobs/page") public Object page(@RequestParam(defaultValue="ALL") String scope,
            @RequestParam(defaultValue="0") int offset){return jobs.page(scope,offset,41);}
    @GetMapping("/jobs/{id}") public Object report(@PathVariable String id,
            @RequestParam(defaultValue="B") String candidate){return reports.report(id,candidate);}
    @PostMapping("/jobs/{id}/cancel") public Object cancel(@PathVariable String id){jobs.cancel(id);return Map.of("stopped",true);}
    @PostMapping("/runs/{id}/review") public Object review(@PathVariable String id,@RequestBody Reports.Review review){
        reports.review(id,review);return Map.of("saved",true);
    }
}
