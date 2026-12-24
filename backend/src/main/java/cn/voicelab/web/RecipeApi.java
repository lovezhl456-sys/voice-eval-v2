package cn.voicelab.web;

import cn.voicelab.jobs.Recipes;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/recipes")
public class RecipeApi {
    private final Recipes recipes;
    private final Access access;
    public RecipeApi(Recipes recipes,Access access){this.recipes=recipes;this.access=access;}
    @GetMapping public Object list(@RequestParam(defaultValue="false") boolean archived){return recipes.list(archived);}
    @GetMapping("/{id}") public Object get(@PathVariable String id){return recipes.open(id);}
    @PostMapping public Object save(@RequestBody Recipes.Create data,HttpServletRequest request){
        access.requireAdmin(request);return recipes.create(data);
    }
    @PostMapping("/{id}/state") public Object change(@PathVariable String id,@RequestBody Recipes.Change body,HttpServletRequest request){
        access.requireAdmin(request);return recipes.archive(id,body.archived());
    }
}
