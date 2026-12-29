package cn.voicelab.web.media;

import cn.voicelab.web.Access;
import cn.voicelab.common.Json;
import cn.voicelab.replay.compare.TrialDiff;
import cn.voicelab.replay.engine.Trial;
import cn.voicelab.replay.store.*;
import jakarta.servlet.http.HttpServletRequest;
import java.util.*;
import org.springframework.web.bind.annotation.*;
import static cn.voicelab.common.Problem.require;

/** 诊断和可导入材料分开生成。白名单中不含运行主键、管理标题、协议信息原文及原声。 */
@RestController
@RequestMapping("/api/media/export")
public final class MediaExport {
    private final Access access;
    private final Revisions revisions;
    private final RunStore runs;
    public MediaExport(Access access,Revisions revisions,RunStore runs){
        this.access=access;this.revisions=revisions;this.runs=runs;
    }
    @ModelAttribute public void admin(HttpServletRequest request){access.requireAdmin(request);}
    @GetMapping("/scene/{id}") public Map<String,Object> synthetic(@PathVariable String id){
        var scene=revisions.scene(id);
        return Map.of("format","voice-synthetic","version",1,"digest",Json.digest(scene),"scene",scene);
    }
    public record Side(int local,int revision,String engine,String build,String mode,String protocol,String rules,
                       String input,String evidence,Trial.Summary summary,List<Trial.Step> steps,List<Trial.Check> checks){}
    public record Report(String format,int version,int from,int through,List<Side> sides,TrialDiff difference){}
    private Side side(int local,RunStore.Stored value,int from,int through){
        var row=value.entry();var d=value.trial().detail();
        var steps=d.steps().stream().filter(s->s.frame()>=from&&s.frame()<=through).toList();
        return new Side(local,row.revision(),row.build().version(),row.build().digest(),row.mode(),row.protocol(),
                value.scene().rules(),row.input(),row.fingerprint(),d.summary(),steps,d.checks());
    }
    @GetMapping("/diagnosis/{id}") public Report diagnosis(@PathVariable String id,
            @RequestParam(required=false) String left,@RequestParam(defaultValue="0") int from,
            @RequestParam(defaultValue="2999") int through){
        require(from>=0&&through>=from&&through<3000,"请选择有效的帧区间");
        var right=runs.read(id);
        if(left==null)return new Report("voice-diagnosis",1,from,through,List.of(side(1,right,from,through)),null);
        var base=runs.read(left);
        var diff=TrialDiff.between(base.scene(),base.trial(),base.entry().build().digest(),
                right.scene(),right.trial(),right.entry().build().digest());
        return new Report("voice-diagnosis",1,from,through,List.of(side(1,base,from,through),side(2,right,from,through)),diff);
    }
}
