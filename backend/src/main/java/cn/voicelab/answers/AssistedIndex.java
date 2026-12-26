package cn.voicelab.answers;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

import static cn.voicelab.common.Problem.require;

/** 只读复听资料。禁止将辅助标签写入人工意见、盲审或验收。 */
@Component
public final class AssistedIndex {
    private record Entry(String id, String mixed, String decision, int number, String topic) {}
    public record Finding(String decision, int number, String topic) {}
    private static final Set<String> GRADES = Set.of("COMPLETE","NECESSARY","GENERAL","OFF_TOPIC",
            "UNKNOWN","NO_AUDIO","PARTIAL","CHECK_TASK");
    private final Map<String,Entry> records;
    public AssistedIndex(@Value("${VOICE_ASSISTED_FILE:}") String file,
                         @Value("${VOICE_ASSISTED_HASH:}") String digest) {
        records = file.isBlank() ? Map.of() : load(Path.of(file),digest);
    }
    private Map<String,Entry> load(Path file,String digest) {
        try {
            require(Files.isRegularFile(file,LinkOption.NOFOLLOW_LINKS) && Files.size(file)<=4_194_304,
                    "复听资料文件无效");
            byte[] data=Files.readAllBytes(file);
            require(Json.hash(data).equals(digest),"复听资料与固定摘要不符");
            var parsed=Json.read(new String(data,StandardCharsets.UTF_8),Entry[].class);
            var result=new HashMap<String,Entry>();
            for(Entry row:parsed){
                require(row.id()!=null && row.id().matches("[a-zA-Z0-9_-]{1,36}") &&
                        row.mixed()!=null && row.mixed().matches("[0-9a-f]{64}") &&
                        row.decision()!=null && GRADES.contains(row.decision()) &&
                        row.number()>0 && row.topic()!=null && row.topic().length()<=96 &&
                        result.putIfAbsent(row.id(),row)==null,"复听资料有重复记录或非法字段");
            }
            return Map.copyOf(result);
        } catch(IOException ex) {
            throw new Problem("无法读取辅助复听资料");
        }
    }
    public boolean enabled(){return !records.isEmpty();}
    public Optional<Finding> match(String run,String mixed){
        var row=records.get(run);
        return row!=null && row.mixed().equals(mixed)
                ? Optional.of(new Finding(row.decision(),row.number(),row.topic())) : Optional.empty();
    }
}
