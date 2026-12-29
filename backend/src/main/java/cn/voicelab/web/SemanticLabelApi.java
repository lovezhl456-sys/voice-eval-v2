package cn.voicelab.web;

import cn.voicelab.answers.semantics.*;
import cn.voicelab.labeling.LabelTasks;
import cn.voicelab.labeling.semantic.SemanticInput.Pin;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/labels/semantic")
public class SemanticLabelApi {
    private final SemanticDesk desk;
    private final SemanticTasks tasks;
    private final Access access;
    public SemanticLabelApi(SemanticDesk desk,SemanticTasks tasks,Access access){
        this.desk=desk;this.tasks=tasks;this.access=access;
    }
    @ModelAttribute public void admin(HttpServletRequest r){access.requireAdmin(r);}
    @PostMapping("/read") public Object read(@RequestBody List<LabelTasks.Entry> entries){return desk.read(entries);}
    @PostMapping("/preview") public Object preview(@RequestBody List<Pin> pins){return tasks.preview(pins);}
    @PostMapping("/start") public Object start(@RequestBody SemanticTasks.Start start){return tasks.start(start);}
    @PostMapping("/states") public Object states(@RequestBody List<String> keys){return tasks.states(keys);}
    @PostMapping("/cancel") public Object cancel(@RequestBody SemanticTasks.Cancel cancel){return tasks.cancel(cancel);}
    @PostMapping("/linked") public Object linked(@RequestBody SemanticLinks.Reference data){return desk.linked(data);}
    @PostMapping("/confirm") public Object confirm(@RequestBody SemanticDesk.Confirmation data){return desk.confirm(data);}
    @PostMapping("/publish") public Object publish(@RequestBody SemanticDesk.Approval data){return desk.publish(data);}
    @GetMapping("/history/{key}") public Object history(@PathVariable String key){return desk.history(key);}
}
