package cn.voicelab.web;

import cn.voicelab.reports.endpoint.FrozenWindows;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/endpoint")
public final class EndpointApi {
    private final FrozenWindows windows;
    private final Access access;
    public EndpointApi(FrozenWindows windows,Access access){this.windows=windows;this.access=access;}

    @GetMapping("/{id}") public List<FrozenWindows.Window> read(@PathVariable String id,HttpServletRequest request){
        access.requireAdmin(request);
        return windows.read(id);
    }
}
