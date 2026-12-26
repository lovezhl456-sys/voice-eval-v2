package cn.voicelab.web;

import cn.voicelab.common.Problem;
import cn.voicelab.reports.issues.IssueDesk;
import cn.voicelab.reports.issues.IssueHistory;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/issues")
public class IssueApi {
    private final IssueDesk issues;
    private final Access access;
    private final boolean enabled;
    public IssueApi(IssueDesk issues,Access access,@Value("${voice.trends}") boolean enabled){
        this.issues=issues;this.access=access;this.enabled=enabled;
    }
    private void check(){if(!enabled)throw new Problem(404,"当前实例已关闭趋势分析");}
    @PostMapping("/query")
    public Object query(@RequestBody IssueDesk.Request request){
        check();return issues.board(request);
    }
    @PostMapping("/events")
    public Object append(@RequestBody IssueHistory.Event event,HttpServletRequest request){
        check();access.requireAdmin(request);return issues.append(event);
    }
}
