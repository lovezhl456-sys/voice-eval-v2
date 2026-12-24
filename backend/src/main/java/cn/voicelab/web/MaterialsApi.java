package cn.voicelab.web;

import cn.voicelab.library.MaterialCatalog;
import cn.voicelab.reports.Snapshots;
import org.springframework.web.bind.annotation.*;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;

@RestController
@RequestMapping("/api/materials")
public class MaterialsApi {
    private final MaterialCatalog catalog;
    private final Snapshots snapshots;
    public MaterialsApi(MaterialCatalog catalog,Snapshots snapshots){this.catalog=catalog;this.snapshots=snapshots;}
    @GetMapping public Object list(@RequestParam(defaultValue="")String suite,@RequestParam(defaultValue="")String q,
            @RequestParam(defaultValue="")String family,@RequestParam(defaultValue="")String lang,
            @RequestParam(defaultValue="")String kind,@RequestParam(defaultValue="0")int page,
            @RequestParam(defaultValue="")String scope,@RequestParam(defaultValue="")String recording,
            @RequestParam(defaultValue="")String mode){
        return catalog.browse(suite,q,family,lang,kind,page,scope,recording,mode);
    }
    @GetMapping("/group") public Object pair(@RequestParam String id){return catalog.group(id,true);}
    @PostMapping("/preview") public Object preview(@RequestBody MaterialCatalog.Pick pick){return catalog.preview(pick);}
    @PostMapping("/prepare") @Transactional public Object prepare(@RequestBody MaterialCatalog.Pick pick){
        var result=catalog.prepare(pick);
        return Map.of("id",snapshots.save("materials",pick.title(),result),"samples",result.get("samples"));
    }
    @GetMapping("/snapshots") public Object list(){return snapshots.list("materials");}
    @GetMapping("/snapshots/{id}") public Object get(@PathVariable String id){return snapshots.get("materials",id);}
}
