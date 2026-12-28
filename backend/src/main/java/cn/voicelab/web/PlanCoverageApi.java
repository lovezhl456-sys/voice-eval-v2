package cn.voicelab.web;

import cn.voicelab.jobs.Plan;
import cn.voicelab.jobs.PlanCoverage;
import cn.voicelab.jobs.PlanFacts;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class PlanCoverageApi {
    private final PlanCoverage coverage;
    private final PlanFacts facts;
    public PlanCoverageApi(PlanCoverage coverage,PlanFacts facts){this.coverage=coverage;this.facts=facts;}

    @PostMapping("/plan/steps")
    public PlanFacts.View steps(@RequestBody Plan.Input input){
        return facts.describe(input);
    }

    @PostMapping("/plan/coverage")
    public PlanCoverage.Coverage preview(@RequestBody PlanCoverage.Request request){
        return coverage.describe(request);
    }
}
