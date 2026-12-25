package cn.voicelab.answers;

import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

// 可选的本地只读实录。只信任启动器固定的目录与清单摘要。网页不能上传、指定文件名或写回数据库。
@Component
public final class AnswerExamples {
    private final String directory,digest;
    private volatile Pack loaded;
    private record Pack(JsonNode index,Set<String> tracks){}
    public AnswerExamples(@Value("${VOICE_ANSWER_EXAMPLES:}") String directory,
                          @Value("${VOICE_ANSWER_EXAMPLES_HASH:}") String digest){
        this.directory=directory;this.digest=digest;
    }
    public boolean enabled(){return !directory.isBlank()&&digest.matches("[a-f0-9]{64}");}

    private byte[] read(String filename,int limit,String hash){
        if(!enabled())throw new Problem(404,"本机未挂载实录");
        var root=Path.of(directory);
        var path=root.resolve(filename);
        require(root.isAbsolute()&&!Files.isSymbolicLink(root)&&Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS),
                "未找到完整的实录资料，请检查本机挂载");
        try(var stream=Files.newInputStream(path,LinkOption.NOFOLLOW_LINKS)){
            byte[] data=stream.readNBytes(limit+1);
            require(data.length>0&&data.length<=limit&&hash.equals(Json.hash(data)),"实录内容与发布清单不一致");
            return data;
        }catch(IOException ex){throw new Problem("无法读取本机实录，请检查本机挂载");}
    }
    private synchronized Pack pack(){
        if(loaded!=null)return loaded;
        var raw=read("index.json",8*1024*1024,digest);
        var index=Json.parse(new String(raw,StandardCharsets.UTF_8));
        require("answer-review-1".equals(index.path("format").asText()),"请核对实录格式版本");
        var tracks=new HashSet<String>();
        collect(index,tracks);
        if(index.has("studies")){
            require(index.path("studies").isArray()&&index.path("studies").size()<=20,"请核对实录分组");
            for(var part:index.path("studies"))collect(part,tracks);
        }
        require(!tracks.isEmpty(),"清单中没有可用音轨");
        loaded=new Pack(index,Set.copyOf(tracks));
        return loaded;
    }
    private static void collect(JsonNode index,Set<String> tracks){
        var rows=index.path("job").path("rows");
        require(rows.isArray()&&!rows.isEmpty()&&rows.size()<=1000&&index.path("scans").isArray()
                &&index.path("tasks").isArray(),"无法读取实录目录");
        for(var row:rows)for(var side:List.of("a","b")){
            var take=row.path(side);
            if(!take.isObject())continue;
            for(var channel:List.of("caller","assistant","mixed")){
                var hash=take.path(channel).asText("");
                require(hash.matches("[a-f0-9]{64}"),"实录缺少声道摘要");
                tracks.add(hash);
            }
        }
    }
    public JsonNode index(){return pack().index();}
    public byte[] audio(String key){
        if(key==null||!key.matches("[a-f0-9]{64}")||!pack().tracks().contains(key))
            throw new Problem(404,"未找到此实录声道");
        return read(key+".wav",8*1024*1024,key);
    }
}
