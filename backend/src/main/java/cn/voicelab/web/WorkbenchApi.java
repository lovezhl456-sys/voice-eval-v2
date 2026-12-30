package cn.voicelab.web;

import cn.voicelab.audio.AudioStore;
import cn.voicelab.reports.Reports;
import cn.voicelab.reports.inspection.InspectionView;
import cn.voicelab.reports.ListeningEvidence;
import cn.voicelab.jobs.*;
import cn.voicelab.library.*;
import cn.voicelab.phone.Phones;
import cn.voicelab.systems.*;
import cn.voicelab.common.Problem;
import cn.voicelab.common.Json;
import com.fasterxml.jackson.annotation.JsonInclude;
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
    // 可执行包以 Maven 写入的版本为准，直接从源码运行时显式标为开发环境。
    private static final String VERSION = Objects.requireNonNullElse(
            WorkbenchApi.class.getPackage().getImplementationVersion(), "dev");
    private final Library library;
    private final Suites suites;
    private final Targets targets;
    private final Planner planner;
    private final Jobs jobs;
    private final HoldoutAudit holdouts;
    private final TaskFeed feed;
    private final BatchControl control;
    private final Reports reports;
    private final Phones phones;
    private final AudioStore audio;
    private final Access access;
    private final boolean bench;
    @Value("${voice.trends}") private boolean trends;
    @Value("${VOICE_LISTEN_DIR:}") private String listenDirectory;
    @Value("${voice.regression}") private boolean regression;
    private final JdbcTemplate db;
    public WorkbenchApi(Library library,Suites suites,Targets targets,Planner planner,Jobs jobs,TaskFeed feed,BatchControl control,Reports reports,
                        Phones phones,AudioStore audio,Access access,JdbcTemplate db,HoldoutAudit holdouts,@Value("${voice.benchmarks}") boolean bench){
        this.library=library;this.suites=suites;this.targets=targets;this.planner=planner;this.jobs=jobs;this.feed=feed;this.control=control;
        this.reports=reports;this.phones=phones;this.audio=audio;this.access=access;this.db=db;this.bench=bench;
        this.holdouts=holdouts;
    }

    @GetMapping("/health") public Object health(){
        return Map.of("status",db.queryForObject("SELECT 1",Integer.class)==1?"ok":"error","version",VERSION);
    }

    private record AudioRefs(List<String> clips,int durationMs) {}
    private record SampleRef(String id,String title,String mode,String source,Integer originalNo,AudioRefs spec,boolean fromLabel,
                             @JsonInclude(JsonInclude.Include.NON_NULL) String labelScope){
        SampleRef(Sample s){this(s.id(),s.title(),s.mode(),s.source(),s.originalNo(),
                new AudioRefs(s.spec().clips(),s.spec().durationMs()),labeled(s),scope(s));}
        private static boolean labeled(Sample s){
            return "USER".equals(s.source())&&s.spec().rule()!=null&&s.spec().rule().contains("\"labelEvent\"");
        }
        // 清单只列检查类型，不下发参考转写、选区判定时间或任务指令。
        private static String scope(Sample s){
            if(!labeled(s))return null;
            try{
                var e=Json.parse(s.spec().rule()).path("labelEvent");
                String action=e.path("action").asText();
                return switch(action){
                    case "WAIT" -> e.path("requireReply").asBoolean()?"WAIT_REPLY":e.path("pauseOnly").asBoolean()?"PAUSE":"WAIT";
                    case "REPLY","CONTINUE","STOP","ASR" -> action;
                    default -> "OTHER";
                };
            }catch(Problem invalid){return "OTHER";}
        }
    }

    @GetMapping("/bootstrap") public Object bootstrap(HttpServletRequest request,@RequestParam(defaultValue="false") boolean unified,
            @RequestParam(defaultValue="false") boolean compact){
        var admin=access.admin(request);
        var list=library.all(bench);
        Map<String,Object> data=new LinkedHashMap<>();
        data.put("trends",trends);data.put("regressionEnabled",regression);
        data.put("csrf",access.token()); data.put("admin",admin);data.put("probe",feed.probePulse(admin));
        data.put("samples",compact?list.stream().map(SampleRef::new).toList():list);
        data.put("sets",suites.all(list,bench));
        data.put("targets",targets.list().stream().map(t->targets.view(t,admin)).toList());
        data.put("localRecognition",admin&&targets.localAvailable());
        data.put("originalRecordings",admin&&bench);
        data.put("phone",phones.details());data.put("jobs",unified?feed.summaries("ALL",0,compact?20:300,admin):feed.list());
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
    @GetMapping("/targets/local-asr") public Object localVersions(HttpServletRequest request){
        access.requireAdmin(request);return targets.localProfiles();
    }
    @PostMapping("/targets/local-asr") public Object localRecognizer(@RequestBody Targets.LocalRequest input,HttpServletRequest request){
        access.requireAdmin(request);return targets.view(targets.local(input),true);
    }
    public record Enable(boolean enabled) {}
    @PostMapping("/targets/{id}/state") public Object enable(@PathVariable String id,@RequestBody Enable body,HttpServletRequest r){
        access.requireAdmin(r);return targets.view(targets.enable(id,body.enabled()),true);
    }
    @PostMapping("/preflight") public Object preview(@RequestBody Plan.Input input,HttpServletRequest request) {
        var plan=planner.preview(input,false,access.admin(request));
        var summary=holdouts.inspect(plan);
        if(summary==null)return plan;
        com.fasterxml.jackson.databind.node.ObjectNode result=Json.MAPPER.valueToTree(plan);
        result.set("cohort",Json.MAPPER.valueToTree(summary));
        return result;
    }
    @PostMapping("/jobs") @ResponseStatus(HttpStatus.ACCEPTED)
    public Plan.Ticket submit(@RequestBody Plan.Submit body,HttpServletRequest r){return jobs.submit(body,access.admin(r));}
    public record Demo(String basis,String requestId) {}
    @PostMapping("/demo") @ResponseStatus(HttpStatus.ACCEPTED)
    public Plan.Ticket demo(@RequestBody Demo body){return jobs.demo(body.basis(),body.requestId());}
    @GetMapping("/tasks") public Object tasks(HttpServletRequest request,@RequestParam(defaultValue="ALL") String scope,
            @RequestParam(defaultValue="0") int offset,@RequestParam(defaultValue="41") int limit,
            @RequestParam(defaultValue="") String q,@RequestParam(defaultValue="") String state){
        return feed.summaries(scope,offset,limit,access.admin(request),q,state);
    }
    @GetMapping("/activity") public Object activity(HttpServletRequest request,@RequestParam(defaultValue="") String job){
        return feed.activity(access.admin(request),job);
    }
    public record Lookup(String requestId,boolean experiment){}
    @PostMapping("/tasks/lookup") public Object lookup(@RequestBody Lookup lookup,HttpServletRequest request){
        if(lookup.experiment())access.requireAdmin(request);
        Problem.require(lookup.requestId()!=null&&lookup.requestId().matches("[a-zA-Z0-9_-]{12,80}"),"无效的提交编号");
        var found=db.queryForList(lookup.experiment()?"SELECT id FROM vl_lab_job WHERE request_id=?":
                "SELECT id FROM vl_job WHERE request_id=?",String.class,lookup.requestId());
        return found.isEmpty()?Map.of():Map.of("id",found.get(0));
    }
    @GetMapping("/jobs") public Object list(){return feed.list();}
    @GetMapping("/jobs/page") public Object page(@RequestParam(defaultValue="ALL") String scope,
            @RequestParam(defaultValue="0") int offset){return feed.page(scope,offset,41);}
    @GetMapping("/jobs/{id}") public Object report(@PathVariable String id,
            @RequestParam(defaultValue="B") String candidate,@RequestParam(defaultValue="false") boolean listening,
            @RequestParam(defaultValue="") String inspection){
        var report=reports.report(id,candidate);
        if(!listening&&"FIXED".equals(report.get("scope"))&&Set.of("first","current").contains(inspection))
            return InspectionView.project(report,"first".equals(inspection));
        if(listening && "FIXED".equals(report.get("scope")) && "B".equals(candidate)){
            @SuppressWarnings("unchecked") var rows=(List<Reports.Row>)report.get("rows");
            report.put("listening",ListeningEvidence.read(listenDirectory,id,rows));
        }
        return report;
    }
    @GetMapping("/jobs/{id}/brief") public Object brief(@PathVariable String id){return reports.brief(id);}
    @GetMapping("/jobs/{id}/peer") public Object peer(@PathVariable String id,@RequestParam String candidate,
            @RequestParam String sample,@RequestParam int round){return reports.peer(id,candidate,sample,round);}
    @GetMapping("/jobs/{id}/endpoint") public Object endpoint(@PathVariable String id,
            @RequestParam(defaultValue="B") String candidate){return reports.endpoint(id,candidate);}
    @PostMapping("/jobs/{id}/pause") public Object pause(@PathVariable String id,HttpServletRequest request){
        return control.pause(id,access.admin(request));
    }
    @PostMapping("/jobs/{id}/remaining") public Object remaining(@PathVariable String id,HttpServletRequest request){
        return control.preview(id,access.admin(request));
    }
    @PostMapping("/jobs/{id}/resume") public Object resume(@PathVariable String id,@RequestBody BatchControl.Resume resume,HttpServletRequest request){
        return control.resume(id,resume,access.admin(request));
    }
    @PostMapping("/jobs/{id}/cancel") public Object cancel(@PathVariable String id){jobs.cancel(id);return Map.of("stopped",true);}
    @PostMapping("/runs/{id}/review") public Object review(@PathVariable String id,@RequestBody Reports.Review review){
        reports.review(id,review);return Map.of("saved",true);
    }
}
