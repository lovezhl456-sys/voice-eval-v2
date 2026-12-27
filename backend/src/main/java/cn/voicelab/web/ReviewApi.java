package cn.voicelab.web;

import cn.voicelab.reports.*;
import cn.voicelab.library.Suites;
import cn.voicelab.common.Problem;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class ReviewApi {
    private final BatchSource batches;
    private final Comparisons comparisons;
    private final Hearings hearing;
    private final Snapshots snapshots;
    private final Suites suites;
    public ReviewApi(BatchSource batches,Comparisons comparisons,Hearings hearing,Snapshots snapshots,Suites suites){
        this.batches=batches;this.comparisons=comparisons;this.hearing=hearing;this.snapshots=snapshots;this.suites=suites;
    }
    @GetMapping("/batches") public Object batches(@RequestParam(defaultValue="true") boolean includeArchive){
        return batches.choices(includeArchive);
    }
    @PostMapping("/compare") public Object compare(@RequestBody Comparisons.Request body){return comparisons.analyze(body);}
    public record Freeze(String title,Comparisons.Request request,String revision){}
    @Transactional
    @PostMapping("/decisions") public Object freeze(@RequestBody Freeze body){
        var report=comparisons.analyze(body.request());
        if(!report.get("revision").equals(body.revision()))
            throw new Problem(409,"报告条件或听评已变化。请重新生成并核对差异后再保存。");
        return Map.of("id",snapshots.save("acceptance",body.title(),report));
    }
    @GetMapping("/decisions") public Object saved(){return snapshots.list("acceptance");}
    @GetMapping("/decisions/{id}") public Object read(@PathVariable String id){return snapshots.get("acceptance",id);}
    @GetMapping("/calls") public Object calls(@RequestParam(defaultValue="")String q,@RequestParam(defaultValue="")String state,
            @RequestParam(defaultValue="")String job,@RequestParam(defaultValue="0")int page){
        return hearing.search(q,state,job,page);
    }
    @GetMapping("/calls/{id}") public Object call(@PathVariable String id,@RequestParam(defaultValue="")String panel){
        return hearing.read(id,panel);
    }
    @PostMapping("/calls/{id}/votes") public Object vote(@PathVariable String id,@RequestBody Hearings.Vote vote){
        return hearing.vote(id,vote);
    }
    @GetMapping("/calls/{id}/votes") public Object previous(@PathVariable String id,@RequestParam String panel,
             @RequestParam String reviewer,@RequestParam int turn){return hearing.previous(id,panel,reviewer,turn);}
    @PostMapping("/blind") public Object saveBlind(@RequestBody Hearings.Panel panel){return Map.of("id",hearing.panel(panel));}
    @GetMapping("/blind") public Object panels(){return snapshots.list("blind");}
    @GetMapping("/blind/{id}") public Object panel(@PathVariable String id){return hearing.panelStats(id);}
    @GetMapping("/legacy-panels") public Object panelsV8(){return snapshots.list("legacy_panel");}
    @GetMapping("/legacy-panels/{id}") public Object panelV8(@PathVariable String id){return snapshots.get("legacy_panel",id);}
    @GetMapping("/sets/{id}/sources") public Object setOrigin(@PathVariable String id){
        return snapshots.list("legacy_set").stream().anyMatch(r->id.equals(r.get("id")))?snapshots.get("legacy_set",id):Map.of();
    }
    @PostMapping("/sets/{id}") public Object revise(@PathVariable String id,@RequestBody Suites.Edit edit){return suites.edit(id,edit);}
    @GetMapping("/sets/{id}/history") public Object history(@PathVariable String id){return suites.history(id);}
    @PostMapping("/holdouts") public Object split(@RequestBody Suites.Split split){return suites.split(split);}
    @GetMapping("/holdouts") public Object splits(){return suites.splits();}
}
