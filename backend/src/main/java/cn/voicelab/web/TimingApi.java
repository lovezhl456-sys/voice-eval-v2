package cn.voicelab.web;

import cn.voicelab.reports.TimingReview;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/timing")
public final class TimingApi {
    private final Access access;
    private final TimingReview timing;
    public TimingApi(Access access,TimingReview timing){this.access=access;this.timing=timing;}
    @ModelAttribute public void admin(HttpServletRequest request){access.requireAdmin(request);}
    @GetMapping("/batches") public Object batches(){return timing.batches();}
    @PostMapping("/review") public Object review(@RequestBody List<String> ids){return timing.review(ids);}
}
