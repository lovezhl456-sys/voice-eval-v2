package cn.voicelab.web;

import cn.voicelab.answers.inspection.*;
import cn.voicelab.reports.inspection.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;
import java.util.List;

@RestController
@RequestMapping("/api/inspections")
public class InspectionApi {
    private final Access access;
    private final InspectionBoard board;
    private final PairedEvidence pairs;
    private final InspectionTasks tasks;
    private final InspectionReviews reviews;
    private final InspectionHistory history;
    private final Verification verification;
    public InspectionApi(PairedEvidence pairs,Access access,InspectionBoard board,InspectionTasks tasks,InspectionReviews reviews,InspectionHistory history,Verification verification){
        this.pairs=pairs;this.history=history;this.verification=verification;
        this.access=access;this.board=board;this.tasks=tasks;this.reviews=reviews;
    }
    @PostMapping("/snapshot/preview") public Object inspect(@RequestBody Verification.Scope scope,HttpServletRequest http){
        access.requireAdmin(http);return verification.preview(scope);
    }
    @PostMapping("/snapshot") public Object save(@RequestBody Verification.Save body,HttpServletRequest http){
        access.requireAdmin(http);return verification.save(body);
    }
    @GetMapping("/snapshots") public Object saved(@RequestParam String job,
            @RequestParam(required=false) String slot,@RequestParam(required=false) String candidate,
            @RequestParam(required=false) String baseline,@RequestParam(defaultValue="0") int offset,
            @RequestParam(required=false) String anchor,HttpServletRequest http){
        access.requireAdmin(http);return verification.list(job,slot,candidate,baseline,offset,anchor);
    }
    @GetMapping("/snapshot/{id}/applicability") public Object applicability(@PathVariable String id,HttpServletRequest http){
        access.requireAdmin(http);return verification.applicability(id);
    }
    @GetMapping("/snapshot/{id}") public Object read(@PathVariable String id,HttpServletRequest http){
        access.requireAdmin(http);return verification.read(id);
    }
    @GetMapping("/history") public Object history(@RequestParam(defaultValue="") String job,HttpServletRequest http){
        access.requireAdmin(http);return history.history(job);
    }
    @PostMapping("/pairs") public Object pairs(@RequestBody List<String> ids,HttpServletRequest http){
        access.requireAdmin(http);return pairs.summary(ids);
    }
    @PostMapping("/read") public Object read(@RequestBody InspectionBoard.Batch request,HttpServletRequest http){
        access.requireAdmin(http);return board.read(request);
    }
    @PostMapping("/preview") public Object preview(@RequestBody InspectionTasks.Selection request,HttpServletRequest http){
        access.requireAdmin(http);return tasks.preview(request);
    }
    @PostMapping("/start") public Object start(@RequestBody InspectionTasks.Submit request,HttpServletRequest http){
        access.requireAdmin(http);return tasks.start(request);
    }
    @PostMapping("/pause") public Object pause(@RequestBody List<InspectionTasks.Change> request,HttpServletRequest http){
        access.requireAdmin(http);return tasks.pause(request);
    }
    @PostMapping("/rubric") public Object rubric(@RequestBody InspectionReviews.Revision request,HttpServletRequest http){
        access.requireAdmin(http);return reviews.rubric(request);
    }
    @PostMapping("/review") public Object review(@RequestBody InspectionReviews.Mark request,HttpServletRequest http){
        access.requireAdmin(http);return reviews.save(request);
    }
}
