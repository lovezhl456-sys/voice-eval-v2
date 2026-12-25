package cn.voicelab.web;

import cn.voicelab.regression.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;
import java.util.*;

@RestController
@RequestMapping("/api")
public class RegressionApi {
    private final Access access;
    private final PlanBook book;
    private final RunQueue queue;
    private final RegressionSpec spec;
    private final RunIndex index;
    private final RunReports reports;
    private final Permits permits;
    RegressionApi(Access access,PlanBook book,RunQueue queue,RegressionSpec spec,RunIndex index,RunReports reports,Permits permits){
        this.access=access;this.book=book;this.queue=queue;this.spec=spec;this.index=index;this.reports=reports;this.permits=permits;
    }
    @GetMapping("/regression-plans") public Object plans(){return book.list();}
    @GetMapping("/regression-recheck/{job}") public Object recheck(@PathVariable String job,
            @RequestParam(defaultValue="B") String candidate,HttpServletRequest req){
        access.requireAdmin(req);
        return reports.recheck(job,candidate);
    }
    @GetMapping("/regression-plans/overview") public Object overview(){return index.dashboard();}
    @GetMapping("/regression-plans/{id}") public Object plan(@PathVariable String id,HttpServletRequest req){
        return index.plan(id,access.admin(req));
    }
    @PostMapping("/regression-plans/preview") public Object preview(@RequestBody RegressionSpec.Settings s,HttpServletRequest req){
        access.requireAdmin(req);return spec.preview(s);
    }
    @PostMapping("/regression-plans") public Object save(@RequestBody RegressionSpec.Save s,HttpServletRequest req){
        access.requireAdmin(req);return book.save(s);
    }
    @PostMapping("/regression-plans/{id}/state") public Object change(@PathVariable String id,@RequestBody PlanBook.State s,HttpServletRequest req){
        access.requireAdmin(req);return book.change(id,s);
    }
    @PostMapping("/regression-plans/{id}/grant") public Object grant(@PathVariable String id,@RequestBody Permits.Consent s,HttpServletRequest req){
        access.requireAdmin(req);return permits.enable(id,s);
    }
    @PostMapping("/regression-plans/{id}/revoke/{grant}") public Object revoke(@PathVariable String id,@PathVariable String grant,HttpServletRequest req){
        access.requireAdmin(req);permits.revoke(id,grant);return Map.of("revoked",true);
    }
    @GetMapping("/regression-plans/{id}/runs/{request}") public Object lookup(
            @PathVariable String id,@PathVariable String request,HttpServletRequest req){
        access.requireAdmin(req);return queue.lookup(id,request);
    }
    @PostMapping("/regression-plans/{id}/runs") public Object start(@PathVariable String id,@RequestBody RunQueue.Start s,HttpServletRequest req){
        access.requireAdmin(req);return queue.start(id,s);
    }
    @PostMapping("/regression-plans/{id}/preview-version") public Object previewVersion(@PathVariable String id,@RequestBody RunQueue.Version s,HttpServletRequest req){
        access.requireAdmin(req);return queue.previewVersion(id,s);
    }
    @PostMapping("/regression-plans/{id}/versions") public Object join(@PathVariable String id,@RequestBody RunQueue.Version s,HttpServletRequest req){
        access.requireAdmin(req);return queue.join(id,s);
    }
    @GetMapping("/regression-runs") public Object list(@RequestParam(defaultValue="") String plan,
             @RequestParam(defaultValue="") String filter,@RequestParam(defaultValue="0") int offset,
             @RequestParam(defaultValue="25") int limit){return index.list(plan,filter,offset,limit);}
    @GetMapping("/regression-runs/{id}") public Object run(@PathVariable String id){return index.run(id);}
    @PostMapping("/regression-runs/{id}/confirm") public Object confirm(@PathVariable String id,
            @RequestBody RunQueue.Confirmation data,HttpServletRequest req){
        access.requireAdmin(req);return queue.confirm(id,data);
    }
    @PostMapping("/regression-runs/{id}/cancel") public Object cancel(@PathVariable String id,HttpServletRequest req){
        access.requireAdmin(req);queue.cancel(id);return Map.of("cancelled",true);
    }
    @GetMapping("/regression-runs/{id}/reports/{version}") public Object read(@PathVariable String id,@PathVariable int version){
        return reports.load(id,version);
    }
    @PostMapping("/regression-runs/{id}/recompute") public Object recompute(@PathVariable String id,HttpServletRequest req){
        access.requireAdmin(req);return Map.of("version",reports.calculate(id));
    }
}
