package cn.voicelab.web;

import cn.voicelab.lab.*;
import cn.voicelab.systems.ModelRoles;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import java.util.*;

@RestController
@RequestMapping("/api/lab")
public class LabApi {
    private final Access access;
    private final LabQueue queue;
    private final ModelRoles roles;
    public LabApi(Access access,LabQueue queue,ModelRoles roles){this.access=access;this.queue=queue;this.roles=roles;}
    @ModelAttribute public void permission(HttpServletRequest r){access.requireAdmin(r);}
    @GetMapping public Object index(){return Map.of("roles",roles.list(),"jobs",queue.list(),"checks",roles.checks());}
    @PostMapping("/roles") public Object create(@RequestBody ModelRoles.Role role){return roles.create(role);}
    @PostMapping("/roles/{id}/state") public Object state(@PathVariable String id,@RequestBody WorkbenchApi.Enable e){
        roles.enable(id,e.enabled());return Map.of("saved",true);
    }
    @PostMapping("/probe/{id}") public Object probe(@PathVariable String id)throws Exception{return roles.probe(id);}
    @PostMapping("/preview") public Object preview(@RequestBody Experiment.Input body){return queue.preview(body);}
    @PostMapping("/jobs") @ResponseStatus(HttpStatus.ACCEPTED)
    public Object submit(@RequestBody Experiment.Submit job){return queue.submit(job);}
    @GetMapping("/jobs/{id}") public Object details(@PathVariable String id){return queue.details(id);}
    @PostMapping("/jobs/{id}/signal") public Object step(@PathVariable String id,@RequestBody Experiment.Signal body){
        return queue.signal(id,body);
    }
    @PostMapping("/jobs/{id}/stop") public Object stop(@PathVariable String id){queue.cancel(id);return Map.of("stopped",true);}
}
