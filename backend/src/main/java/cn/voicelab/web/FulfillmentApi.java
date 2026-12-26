package cn.voicelab.web;

import cn.voicelab.lab.fulfillment.FulfillmentService;
import jakarta.servlet.http.HttpServletRequest;
import java.util.Map;
import org.springframework.web.bind.annotation.*;
import static cn.voicelab.lab.fulfillment.Fulfillment.*;

@RestController
@RequestMapping("/api/fulfillment")
public class FulfillmentApi {
    private final Access access;
    private final FulfillmentService service;
    public FulfillmentApi(Access access,FulfillmentService service){
        this.access=access;
        this.service=service;
    }

    @ModelAttribute public void permission(HttpServletRequest request){access.requireAdmin(request);}
    @GetMapping public Catalog catalog(){return service.catalog();}
    @GetMapping("/lab/{id}") public Result lab(@PathVariable String id){return service.lab(id);}
    @PostMapping("/preview") public Result preview(@RequestBody Input input){return service.preview(input);}

    @PostMapping("/save")
    public Map<String,String> save(@RequestBody Save request){
        return Map.of("id",service.save(request));
    }
}
