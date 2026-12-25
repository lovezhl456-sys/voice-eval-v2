package cn.voicelab.answers;

import cn.voicelab.common.*;
import java.nio.file.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class AnswerExamplesTest {
    @TempDir Path root;
    @Test void disabledWithoutBothFields(){
        var a=new AnswerExamples(root.toString(),"");
        assertFalse(a.enabled());
        assertEquals(404,assertThrows(Problem.class,a::index).status);
        assertFalse(new AnswerExamples("","0".repeat(64)).enabled());
    }
    @Test void onlyListedAudioWithCorrectDigestCanBeRead()throws Exception{
        byte[] raw={1,4,8},other={3,4,2};
        var key=Json.hash(raw);
        var file=root.resolve(key+".wav");
        Files.write(file,raw);
        Files.write(root.resolve(Json.hash(other)+".wav"),other);
        var lane=Map.of("caller",key,"assistant",key,"mixed",key);
        var body=Map.of("format","answer-review-1","job",Map.of("rows",List.of(Map.of("a",lane))),
                "scans",List.of(),"tasks",List.of());
        var index=Files.writeString(root.resolve("index.json"),Json.write(body));
        var examples=new AnswerExamples(root.toString(),Json.hash(Files.readAllBytes(index)));
        assertEquals("answer-review-1",examples.index().path("format").asText());
        assertArrayEquals(raw,examples.audio(key));
        for(var ref:List.of("../index.json",Json.hash(other),key+".wav"))
            assertEquals(404,assertThrows(Problem.class,()->examples.audio(ref)).status);
        Files.write(file,other);
        assertThrows(Problem.class,()->examples.audio(key));
        Files.delete(file);
        Files.createSymbolicLink(file,Files.write(root.resolve("alternate"),raw));
        assertThrows(Problem.class,()->examples.audio(key));
        var stale=new AnswerExamples(root.toString(),"1".repeat(64));
        assertThrows(Problem.class,stale::index);
    }
}
