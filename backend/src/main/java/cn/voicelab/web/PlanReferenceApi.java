package cn.voicelab.web;

import cn.voicelab.reports.inspection.InspectionHistory;
import cn.voicelab.reports.inspection.PlanReference;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/plan")
public class PlanReferenceApi {
    private final Access access;
    private final InspectionHistory history;
    private final PlanReference reference;
    public PlanReferenceApi(Access access,InspectionHistory history,PlanReference reference){
        this.access=access;this.history=history;this.reference=reference;
    }
    @GetMapping("/references")
    public Object catalog(HttpServletRequest request){
        access.requireAdmin(request);
        return history.catalog();
    }
    @GetMapping("/reference")
    public Object read(@RequestParam String job,@RequestParam String candidate,HttpServletRequest request){
        access.requireAdmin(request);
        return reference.read(job,candidate);
    }
    @GetMapping("/progress")
    public Object progress(@RequestParam String job,HttpServletRequest request){
        access.requireAdmin(request);
        return reference.progress(job);
    }
}
