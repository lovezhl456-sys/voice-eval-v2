package cn.voicelab.web;

import cn.voicelab.lab.trials.TrialStore;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

/** 保存必须经过各专项的校验与重算。此入口仅读取已保存结果。 */
@RestController
@RequestMapping("/api/trials")
public final class TrialApi {
    private final Access access;
    private final TrialStore store;

    public TrialApi(Access access, TrialStore store) {
        this.access = access;
        this.store = store;
    }

    @ModelAttribute public void admin(HttpServletRequest request) {
        access.requireAdmin(request);
    }

    @GetMapping("/{kind}")
    public TrialStore.Page list(@PathVariable String kind, @RequestParam(defaultValue="0") int page) {
        return store.history(kind, page);
    }

    @GetMapping("/{kind}/{id}")
    public TrialStore.Detail detail(@PathVariable String kind, @PathVariable String id) {
        return store.get(kind, id);
    }
}
