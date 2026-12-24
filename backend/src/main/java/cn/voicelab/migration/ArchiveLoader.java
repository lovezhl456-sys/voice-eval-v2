package cn.voicelab.migration;

import cn.voicelab.common.Json;
import cn.voicelab.library.Library;
import cn.voicelab.library.Sample;
import com.fasterxml.jackson.databind.JsonNode;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import static cn.voicelab.common.Problem.require;

// V8 导入只从部署者指定的本机清单读取。媒体可幂等续传，最后一次性提交题目和报告索引。
@Component
public class ArchiveLoader implements ApplicationRunner {
    private final JdbcTemplate db;
    private final Library library;
    private final TransactionTemplate tx;
    private final String manifest, media;
    private final Map<Integer,String> numbers=new HashMap<>();

    public ArchiveLoader(JdbcTemplate db,Library library,TransactionTemplate tx,
            @Value("${voice.archive}") String manifest,@Value("${voice.media-source}") String media) {
        this.db=db;this.library=library;this.tx=tx;this.manifest=manifest;this.media=media;
    }

    @Override public void run(ApplicationArguments args) throws Exception {
        if(manifest.isBlank())return;
        Path archive=Path.of(manifest);
        require(!media.isBlank() && Files.isRegularFile(archive) && Files.isDirectory(Path.of(media)),
                "旧版迁移需提供导出清单和录音目录");
        String fp=checksum(archive);
        if(db.queryForObject("SELECT count(*) FROM vl_import WHERE fingerprint=?",Integer.class,fp)>0) {
            LoggerFactory.getLogger(getClass()).info("相同历史清单已导入，无需重复写入");
            return;
        }
        try(var input=new ClassPathResource("presets/sample.json").getInputStream()){
            for(var n:Json.MAPPER.readTree(input).path("cases"))numbers.put(numbers.size()+1,n.path("id").asText());
        }
        require(numbers.size()==120,"固定样本清单不完整");
        Set<String> verified=new HashSet<>();
        Path directory=Path.of(media).toRealPath();
        try(var lines=Files.lines(archive)){
            var rows=lines.filter(line->line.startsWith("{\"kind\":\"media\",")).iterator();
            List<Object[]> batch=new ArrayList<>();
            long bytes=0;
            while(rows.hasNext()){
                var row=Json.parse(rows.next());
                String key=row.path("key").asText();
                require(key.matches("[a-f0-9]{64}"),"录音键无效");
                Path wav=directory.resolve(key+".wav");
                require(!Files.isSymbolicLink(wav) && Files.isRegularFile(wav) && Files.size(wav)<=32*1024*1024,
                        "历史录音缺失或无效");
                byte[] file=Files.readAllBytes(wav);
                require(Json.hash(file).equals(row.path("sha256").asText()),"历史录音已变化，请重新导出");
                verified.add(key);
                batch.add(new Object[]{key,file,row.path("ms").asInt()});
                bytes+=file.length;
                if(batch.size()>=80 || bytes>=5*1024*1024){saveAudio(batch);bytes=0;}
            }
            saveAudio(batch);
        }
        tx.executeWithoutResult(status->{
            try(var lines=Files.lines(archive)) {
                lines.map(Json::parse).forEach(row->{
                    switch (row.path("kind").asText()){
                        case "sample" -> importSample(row,verified);
                        case "report" -> importReport(row,verified);
                        case "media" -> require(verified.contains(row.path("key").asText()),"缺少对应音频");
                        default -> throw new IllegalArgumentException("未知导入记录类型");
                    }
                });
                require(fp.equals(checksum(archive)),"迁移期间清单有变化");
                db.update("INSERT INTO vl_import(fingerprint) VALUES (?)",fp);
            } catch(IOException e){throw new UncheckedIOException(e);}
        });
        LoggerFactory.getLogger(getClass()).info("导入完成，已核对 {} 份历史录音",verified.size());
    }

    private String checksum(Path file)throws IOException{
        try(var source=Files.newInputStream(file)){
            var digest=MessageDigest.getInstance("SHA-256");
            new DigestInputStream(source,digest).transferTo(OutputStream.nullOutputStream());
            return HexFormat.of().formatHex(digest.digest());
        }catch(NoSuchAlgorithmException e){throw new IllegalStateException(e);}
    }

    private void saveAudio(List<Object[]> batch){
        if(batch.isEmpty())return;
        tx.executeWithoutResult(s->db.batchUpdate("""
            INSERT INTO vl_audio(id,wav,duration_ms) VALUES(?,?,?) ON DUPLICATE KEY UPDATE id=id
            """,batch));
        batch.clear();
    }

    private void importSample(JsonNode row,Set<String> verified){
        var spec=Json.read(row.get("spec").toString(),Sample.Spec.class);
        require(!spec.clips().isEmpty() && verified.containsAll(spec.clips()),"题目录音未核验");
        var number=row.path("originalNo");
        String fp=row.path("fingerprint").asText();
        require(fp.matches("[a-f0-9]{64}"),"历史输入指纹无效");
        require(number.isNull() || row.path("benchmarkId").asText().equals(numbers.get(number.asInt())),
                "导入题号与固定清单不符");
        var result=library.save(row.path("source").asText(),row.path("title").asText(),row.path("mode").asText(),
                spec,number.isNull()?null:number.asInt(),fp);
        require(result.spec().equals(spec),"历史题目的录音或指令已经变化");
    }
    private void importReport(JsonNode row,Set<String> verified) {
        String route=row.path("route").asText();
        require(route.matches("[A-Za-z0-9_/+.-]{1,245}"),"旧报告地址无效");
        for(var clip:row.path("payload").path("audio"))
            require(verified.contains(clip.path("hash").asText()),"缺少历史通话音轨");
        db.update("""
            INSERT INTO vl_archive(route,title,category,payload,recorded) VALUES(?,?,?,?,?)
            ON DUPLICATE KEY UPDATE route=route
            """,route,row.path("title").asText(),row.path("category").asText(),row.path("payload").toString(),
                row.path("recorded").asText(""));
    }
}
