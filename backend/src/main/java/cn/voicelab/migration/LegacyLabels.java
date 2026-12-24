package cn.voicelab.migration;

import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.*;
import java.util.*;
import org.springframework.boot.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import static cn.voicelab.common.Problem.require;

@Component
public class LegacyLabels implements ApplicationRunner {
    private final JdbcTemplate db;
    private final TransactionTemplate transaction;
    private final String path;
    public LegacyLabels(JdbcTemplate db,TransactionTemplate transaction,@Value("${VOICE_LABEL_DIR:}")String path){
        this.db=db;this.transaction=transaction;this.path=path;
    }
    public void run(ApplicationArguments args)throws Exception{
        if(path.isBlank())return;
        Path root=Path.of(path).toRealPath(),tracks=root.resolve("wav");
        require(!Files.isSymbolicLink(tracks),"标注音轨目录不能是软链接");
        var records=Files.readAllLines(root.resolve("labels.ndjson")).stream().map(Json::parse).toList();
        var suites=Files.readAllLines(root.resolve("sets.ndjson")).stream().map(Json::parse).toList();
        Path panels=root.resolve("panels.ndjson");
        List<JsonNode> groups=Files.exists(panels)?Files.readAllLines(panels).stream().map(Json::parse).toList():List.of();
        var hashes=new HashSet<String>();
        int count=0;
        for(var record:records){
            count+=record.path("items").size();
            for(String key:List.of("track","other")){
                String hash=record.path(key).asText();
                if(key.equals("other")&&hash.isBlank())continue;
                require(hash.matches("[a-f0-9]{64}"),"标注音频编号无效");
                if(!hashes.add(hash))continue;
                var file=tracks.resolve(hash+".wav");
                require(!Files.isSymbolicLink(file)&&Files.size(file)<48000000,"音轨无效或超过大小限制");
                var bytes=Files.readAllBytes(file);
                require(Json.hash(bytes).equals(hash),"标注音轨校验失败");
                db.update("INSERT INTO vl_audio(id,wav,duration_ms) VALUES(?,?,?) ON DUPLICATE KEY UPDATE id=id",
                        hash,bytes,record.path("durationMs").asInt());
            }
        }
        transaction.executeWithoutResult(status->{
            for(var r:records){
                require(!r.path("allowed").asBoolean() || r.path("split").asText().equals("train"),"评测集不可用于训练");
                db.update("""
                  INSERT INTO vl_annotation(id,version,kind,title,payload) VALUES(?,1,'annotation',?,?)
                  ON DUPLICATE KEY UPDATE id=id
                  """,r.path("id").asText(),r.path("title").asText(),Json.write(r));
            }
            for(var s:suites)importSuite(s);
            for(var p:groups)db.update("""
                INSERT INTO vl_snapshot(id,kind,title,payload) VALUES(?,'legacy_panel',?,?) ON DUPLICATE KEY UPDATE id=id
                """,p.path("id").asText(),p.path("title").asText(),Json.write(p));
        });
        System.out.printf("标注 %d 组、%d 段、%d 轨，自建回归集 %d 个%n",records.size(),count,hashes.size(),suites.size());
    }
    private void importSuite(JsonNode suite){
        var samples=new LinkedHashSet<String>();
        for(var row:suite.path("items")){
            var found=db.queryForList("SELECT id FROM vl_sample WHERE fingerprint=?",String.class,row.path("fingerprint").asText());
            require(found.size()==1,"旧回归集引用的录音尚未导入");
            samples.add(found.get(0));
        }
        String id=suite.path("id").asText();
        require(!samples.isEmpty(),"旧回归集为空");
        int created=db.update("INSERT IGNORE INTO vl_suite(id,name,samples) VALUES(?,?,?)",id,suite.path("name").asText(),Json.write(samples));
        if(created>0){
            db.update("INSERT INTO vl_suite_revision(suite_id,version,samples,paused) VALUES(?,1,?,false)",id,Json.write(samples));
            db.update("INSERT INTO vl_snapshot(id,kind,title,payload) VALUES(?,'legacy_set',?,?)",id,suite.path("name").asText(),Json.write(suite));
        }
    }
}
