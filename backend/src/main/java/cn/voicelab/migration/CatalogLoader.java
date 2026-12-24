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

// 只接受部署者指定的本地目录。网页请求不能传文件路径，也不启动旧工作台。
@Component
public class CatalogLoader implements ApplicationRunner {
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    private final String directory;
    private final Set<String> hashes=new HashSet<>();
    public CatalogLoader(JdbcTemplate db,TransactionTemplate tx,@Value("${VOICE_CATALOG_DIR:}") String directory){
        this.db=db;this.tx=tx;this.directory=directory;
    }
    public void run(ApplicationArguments args)throws Exception{
        if(directory.isBlank())return;
        Path root=Path.of(directory).toRealPath();
        require(Files.isDirectory(root),"语料导入目录不存在");
        Path audio=root.resolve("wav");
        require(!Files.isSymbolicLink(audio),"音频目录不能是符号链接");
        var rows=new ArrayList<Object[]>();
        var clips=new ArrayList<Object[]>();
        long bytes=0;
        try(var lines=Files.lines(root.resolve("entries.ndjson"))){
            var cursor=lines.iterator();
            while(cursor.hasNext()){
                var line=cursor.next();
                var d=Json.parse(line);
                for(var clip:d.path("clips")){
                    String hash=clip.path("hash").asText();
                    if(!hashes.add(hash))continue;
                    require(hash.matches("[0-9a-f]{64}"),"音频摘要无效");
                    Path wav=audio.resolve(hash+".wav");
                    require(!Files.isSymbolicLink(wav) && Files.size(wav)<=32*1024*1024,"无效音频文件");
                    byte[] blob=Files.readAllBytes(wav);
                    require(Json.hash(blob).equals(hash) && blob.length>44,"原声校验失败");
                    clips.add(new Object[]{hash,blob,clip.path("ms").asInt()});
                    bytes+=blob.length;
                    if(bytes>=6*1024*1024){flush(clips);bytes=0;}
                }
                String id=Problem.label(d.path("id").asText(),190,"题号");
                rows.add(new Object[]{id,d.path("suite").asText(),d.path("family").asText(),d.path("language").asText(),
                    d.path("title").asText(),d.path("pair").asText(),d.path("revision").asText(),!d.path("clips").isEmpty(),line});
            }
        }
        flush(clips);
        tx.executeWithoutResult(s->{
            for(int i=0;i<rows.size();i+=250)db.batchUpdate("""
                INSERT INTO vl_material(id,suite,family,lang,title,pair_key,revision,recorded,payload) VALUES(?,?,?,?,?,?,?,?,?)
                ON DUPLICATE KEY UPDATE id=id
                """,rows.subList(i,Math.min(rows.size(),i+250)));
            db.update("""
                INSERT IGNORE INTO vl_prepared(material_id,sample_id)
                SELECT m.id,s.id FROM vl_sample s JOIN vl_material m
                 ON m.id=JSON_UNQUOTE(JSON_EXTRACT(IF(JSON_VALID(s.spec->>'$.rule'),s.spec->>'$.rule','{}'),'$.id')) WHERE s.source='BENCH'
                   AND JSON_VALID(s.spec->>'$.rule')
                """);
        });
        System.out.println("语料导入核验 "+rows.size()+" 条，音频 "+hashes.size()+" 份");
    }
    private void flush(List<Object[]> batch){
        if(batch.isEmpty())return;
        tx.executeWithoutResult(s->db.batchUpdate("""
            INSERT INTO vl_audio(id,wav,duration_ms) VALUES(?,?,?) ON DUPLICATE KEY UPDATE id=id
            """,batch));
        batch.clear();
    }
}
