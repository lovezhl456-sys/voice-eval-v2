package cn.voicelab.jobs;

import cn.voicelab.common.Json;
import cn.voicelab.library.InputIdentity;
import cn.voicelab.library.Library;
import cn.voicelab.library.Sample;
import java.io.IOException;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

/** 仅从已选题和原批次读取覆盖范围。不连接目标、不探测模型，也不产生计划或授权。 */
@Service
public final class PlanCoverage {
    public record Request(List<String> samples,String mode,String basis,String basisSlot){}
    public record Coverage(Map<String,String> languages,Map<String,Integer> recordedWires,
                           Map<String,Integer> deliveredWires,int plain,int prompted,int instructions,
                           String basisTarget,int basisAttempts){}
    private final JdbcTemplate db;
    private final Library library;
    private final boolean bench;
    private final Map<Integer,String> presets=new HashMap<>();

    public PlanCoverage(JdbcTemplate db,Library library,@Value("${voice.benchmarks}") boolean bench) throws IOException {
        this.db=db;
        this.library=library;
        this.bench=bench;
        if(bench)try(var in=new ClassPathResource("presets/sample.json").getInputStream()){
            for(var item:Json.MAPPER.readTree(in).path("cases"))presets.put(presets.size()+1,item.path("lang").asText());
        }
    }

    public Coverage describe(Request request){
        require(request!=null&&request.mode()!=null&&Set.of("DIRECT","PHONE","PCMA").contains(request.mode()),"请选择固定回放方式");
        var ids=request.samples();
        require(ids!=null&&!ids.isEmpty()&&ids.size()<=400&&ids.stream().allMatch(id->id!=null&&!id.isBlank())
                &&new HashSet<>(ids).size()==ids.size(),"请选取 1 至 400 道不同的题目");
        String marks=String.join(",",Collections.nCopies(ids.size(),"?"));
        var samples=library.samples("WHERE id IN ("+marks+") AND source IN ("+(bench?"'USER','BENCH'":"'USER'")+")",ids.toArray());
        require(samples.size()==ids.size(),"部分用例已不可用，请重新选择");
        var languages=new HashMap<String,Set<String>>();
        db.query("""
            SELECT c.sample_id,a.payload->>'$.lang'
            FROM vl_label_case c JOIN vl_annotation a ON c.annotation_id=a.id AND c.version=a.version
            WHERE c.sample_id IN (
            """+marks+")",rs->{addLanguage(languages,rs.getString(1),rs.getString(2));},ids.toArray());
        if(bench)db.query("""
            SELECT p.sample_id,m.lang FROM vl_prepared p JOIN vl_material m ON m.id=p.material_id
            WHERE p.sample_id IN (
            """+marks+")",rs->{addLanguage(languages,rs.getString(1),rs.getString(2));},ids.toArray());
        for(var sample:samples)if("BENCH".equals(sample.source())){
            if(sample.originalNo()!=null)addLanguage(languages,sample.id(),presets.get(sample.originalNo()));
            if(sample.spec().rule()!=null&&!sample.spec().rule().isBlank()){
                var rule=Json.parse(sample.spec().rule());
                addLanguage(languages,sample.id(),rule.path("lang").asText());
                addLanguage(languages,sample.id(),rule.path("language").asText());
            }
        }
        String target="";
        int attempts=0;
        if(request.basis()!=null&&!request.basis().isBlank()){
            require(request.basisSlot()!=null&&request.basisSlot().matches("[A-E]"),"请检查基线版本");
            var params=new ArrayList<Object>(ids);
            params.add(request.basis());params.add(request.basisSlot());
            var rows=db.queryForList("SELECT target_id,COUNT(*) n,COUNT(DISTINCT sample_id) covered FROM vl_run WHERE sample_id IN ("+marks+
                    ") AND job_id=? AND slot=? GROUP BY target_id",params.toArray());
            if(rows.size()==1&&((Number)rows.getFirst().get("covered")).intValue()==ids.size()){
                target=Objects.toString(rows.getFirst().get("target_id"),"");
                attempts=((Number)rows.getFirst().get("n")).intValue();
            }
        }
        return summarize(samples,request.mode(),languages,target,attempts);
    }

    // 冲突的语种不猜测。仅保留语言代码，不向浏览器返回转写或判据。
    static void addLanguage(Map<String,Set<String>> found,String id,String value){
        if(value==null)return;
        String code=value.strip().toLowerCase(Locale.ROOT).split("[-_]",2)[0];
        code=switch(code){
            case "cmn","zho"->"zh";
            case "eng"->"en";
            case "ind"->"id";
            default->code;
        };
        if(code.matches("[a-z]{2,3}")&&!Set.of("und","unk").contains(code))
            found.computeIfAbsent(id,k->new HashSet<>()).add(code);
    }

    static Coverage summarize(List<Sample> samples,String mode,Map<String,Set<String>> found,String target,int attempts){
        var languages=new LinkedHashMap<String,String>();
        var recorded=new TreeMap<String,Integer>();
        var delivered=new TreeMap<String,Integer>();
        var plain=new HashSet<String>();
        var prompted=new HashSet<String>();
        var instructions=new HashSet<String>();
        for(var sample:samples){
            var codes=found.getOrDefault(sample.id(),Set.of());
            languages.put(sample.id(),codes.size()==1?codes.iterator().next():"");
            var spec=sample.spec();
            var wire=Objects.toString(spec.wire(),"").toLowerCase(Locale.ROOT);
            recorded.merge(Set.of("pcm","pcmu","pcma").contains(wire)?wire:"unknown",1,Integer::sum);
            delivered.merge(InputIdentity.wire(spec,mode),1,Integer::sum);
            String audio=InputIdentity.key(spec,sample.mode(),mode,"ECHO");
            plain.add(audio);
            prompted.add(spec.instruction()==null||spec.instruction().isEmpty()?audio:
                    InputIdentity.key(spec,sample.mode(),mode,"CASCADE"));
            if(spec.instruction()!=null&&!spec.instruction().isBlank())instructions.add(spec.instruction());
        }
        return new Coverage(languages,recorded,delivered,plain.size(),prompted.size(),instructions.size(),target,attempts);
    }
}
