package cn.voicelab.web;

import cn.voicelab.phone.Replay;
import cn.voicelab.reports.Snapshots;
import cn.voicelab.common.Problem;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.*;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/replay")
public class ReplayApi {
    private final Replay replay;
    private final Snapshots snapshots;
    private final Access access;
    public ReplayApi(Replay replay,Snapshots snapshots,Access access){this.replay=replay;this.snapshots=snapshots;this.access=access;}
    @ModelAttribute public void admin(HttpServletRequest request){access.requireAdmin(request);}
    @GetMapping public Object list(){return snapshots.list("replay");}
    @GetMapping("/{id}") public Object get(@PathVariable String id){return snapshots.get("replay",id);}
    @PostMapping @Transactional
    public Object run(@RequestParam MultipartFile file,@RequestParam String title,@RequestParam int stream,
            @RequestParam int lossPct,@RequestParam int jitterMs,@RequestParam int bufferMs,@RequestParam long seed,
            @RequestParam(defaultValue="false")boolean authorized)throws IOException{
        Problem.require(authorized,"请确认使用抓包录音的权限");
        var result=replay.simulate(file.getBytes(),new Replay.Settings(stream,lossPct,jitterMs,bufferMs,seed));
        return Map.of("id",snapshots.save("replay",title,result));
    }
}
