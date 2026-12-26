package cn.voicelab.answers;
import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import java.nio.file.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class AssistedIndexTest {
    @TempDir Path dir;
    @Test void requiresSameRecordingAndRun() throws Exception{
        var file=dir.resolve("test.json");
        var entry=Json.write(java.util.Map.of("id","one","mixed","a".repeat(64),"decision","COMPLETE","number",1,"topic","题目"));
        Files.writeString(file,"["+entry+"]");
        var hash=Json.hash(Files.readAllBytes(file));
        var data=new AssistedIndex(file.toString(),hash);
        assertEquals("COMPLETE",data.match("one","a".repeat(64)).orElseThrow().decision());
        assertTrue(data.match("two","a".repeat(64)).isEmpty());
        assertTrue(data.match("one","b".repeat(64)).isEmpty());
        assertFalse(new AssistedIndex("","").enabled());
        Files.writeString(file,"["+entry+","+entry+"]");
        assertThrows(Problem.class,()->new AssistedIndex(file.toString(),hash));
        assertThrows(Problem.class,()->new AssistedIndex(file.toString(),Json.hash(Files.readAllBytes(file))));
    }
}
