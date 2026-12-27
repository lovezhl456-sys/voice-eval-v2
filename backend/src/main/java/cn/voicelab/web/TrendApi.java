package cn.voicelab.web;

import cn.voicelab.common.Problem;
import cn.voicelab.reports.*;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;
import java.util.*;

@RestController
@RequestMapping("/api/trends")
public class TrendApi {
    private final TrendCatalog catalog;
    private final TrendAnalysis analysis;
    private final Snapshots snapshots;
    private final Access access;
    private final boolean enabled;

    public TrendApi(TrendCatalog catalog,TrendAnalysis analysis,Snapshots snapshots,Access access,
                    @Value("${voice.trends}") boolean enabled){
        this.catalog=catalog;this.analysis=analysis;this.snapshots=snapshots;this.access=access;this.enabled=enabled;
    }
    private void check(){if(!enabled)throw new Problem(404,"当前实例已关闭趋势分析");}

    @GetMapping("/options") public Object options(@RequestParam(defaultValue="true") boolean includeArchive){
        check();return Map.of("items",catalog.choices(includeArchive),"series",snapshots.list("trend"));
    }
    @PostMapping public Object trends(@RequestBody TrendAnalysis.Request request){
        check();return analysis.analyze(request);
    }
    public record Save(String title,TrendAnalysis.Request request) {}
    @PostMapping("/series") public Object save(@RequestBody Save body,HttpServletRequest r){
        check();access.requireAdmin(r);
        analysis.analyze(body.request());
        return Map.of("id",snapshots.save("trend",body.title(),body.request()));
    }
    @GetMapping("/series/{id}") public Object read(@PathVariable String id){
        check();return snapshots.get("trend",id);
    }
}
