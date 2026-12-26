package cn.voicelab.web;

import cn.voicelab.jobs.PlanCoverage;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class PlanCoverageApi {
    private final PlanCoverage coverage;
    public PlanCoverageApi(PlanCoverage coverage){this.coverage=coverage;}

    @PostMapping("/plan/coverage")
    public PlanCoverage.Coverage preview(@RequestBody PlanCoverage.Request request){
        return coverage.describe(request);
    }
}
