package cn.voicelab.reports;

import cn.voicelab.common.Json;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/** 录音的独立复查坐标。拒绝过期、串题、缺轨和越界文件，失败不影响原报告、复听或历史评分。 */
public final class ListeningEvidence {
    private ListeningEvidence(){}
    private static final Set<String> TAGS=Set.of("ok","early","missing","object","condition","clarify","repeat",
            "claim","unclear","hold","cut","format","failed","late","partial","stale","pending");
    public record Hint(String run,String caller,String assistant,Integer endMs,Integer voiceMs,Integer usefulMs,
                       Integer pointMs,List<String> tags,String topic){}
    public record Sheet(int version,String job,List<Hint> items){}
    public record Result(String state,Map<String,Hint> items){}
    private static boolean within(Integer value,int duration){return value==null||value>=0&&value<duration;}

    public static Result read(String directory,String job,List<Reports.Row> rows){
        if(directory==null||directory.isBlank()||!job.matches("[a-f0-9-]{36}"))return new Result("none",Map.of());
        try{
            var folder=Path.of(directory);
            if(!folder.isAbsolute()||Files.isSymbolicLink(folder))return new Result("invalid",Map.of());
            var file=folder.resolve(job+".json");
            if(Files.notExists(file,LinkOption.NOFOLLOW_LINKS))return new Result("none",Map.of());
            if(!Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS)||Files.size(file)>1024*1024)return new Result("invalid",Map.of());
            var sheet=Json.MAPPER.readValue(Files.readAllBytes(file),Sheet.class);
            if(sheet.version()!=1||!job.equals(sheet.job())||sheet.items().size()>2000)return new Result("invalid",Map.of());
            var records=new LinkedHashMap<String,Reports.Take>();
            for(var row:rows){
                if(row.a()!=null)records.put(row.a().id(),row.a());
                if(row.b()!=null)records.put(row.b().id(),row.b());
            }
            var hints=new LinkedHashMap<String,Hint>();
            int rejected=0;
            for(var hint:sheet.items()){
                var run=records.get(hint.run());
                if(run==null||run.result()==null||run.assistant()==null||run.caller()==null||
                   !run.assistant().equals(hint.assistant())||!run.caller().equals(hint.caller())){
                    rejected++;continue;
                }
                int duration=run.result().durationMs();
                if(!within(hint.endMs(),duration)||!within(hint.voiceMs(),duration)||
                   !within(hint.usefulMs(),duration)||!within(hint.pointMs(),duration)||
                   hint.topic()!=null&&(hint.topic().length()>80||hint.topic().chars().anyMatch(Character::isISOControl))||
                   hint.tags()==null||hint.tags().isEmpty()||hint.tags().size()>8||!TAGS.containsAll(hint.tags())||
                   hint.usefulMs()!=null&&(hint.endMs()==null||hint.voiceMs()==null||
                       hint.usefulMs()<Math.max(hint.endMs(),hint.voiceMs())||hint.tags().contains("failed")||
                       hint.tags().contains("missing")||hint.tags().contains("hold"))){
                    rejected++;continue;
                }
                if(hints.putIfAbsent(hint.run(),hint)!=null)return new Result("invalid",Map.of());
            }
            return new Result(rejected==0?"ready":"partial",Map.copyOf(hints));
        }catch(Exception invalid){return new Result("invalid",Map.of());}
    }
}
