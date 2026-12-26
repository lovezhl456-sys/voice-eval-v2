package cn.voicelab.web;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import java.io.IOException;
import java.nio.file.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import static org.junit.jupiter.api.Assertions.*;

class EndpointScoresApiTest {
    @TempDir Path temp;
    private static final String ROW="""
            {"sample":"s","originMs":500,"kind":"end","frames":[[50,50,0.5],[100,100,0.6]]}
            """;
    private static final String FILE="""
            {"version":1,"causal":true,"job":"j","stepMs":50,"detector":"test-v1","rows":[%s]}
            """.formatted(ROW);
    private EndpointScoresApi load(String text) throws IOException {
        var path=Files.writeString(temp.resolve("scores.json"),text);
        return new EndpointScoresApi(null,path.toString(),Json.hash(Files.readAllBytes(path)));
    }

    @Test void validateCausalEnvelope() throws IOException {
        load(FILE);
        for(String bad:new String[]{
                FILE.replace("true","\"true\""),FILE.replace("\"version\":1","\"version\":1.5"),
                FILE.replace("test-v1","   "),FILE.replace(ROW,ROW+","+ROW),FILE.replace(ROW,""),
                FILE.replace("100,100","100,10"),FILE.replace("100,100","100,101"),
                FILE.replace("50","60").replace("100","120"),FILE+"{}"
        }) assertThrows(Problem.class,()->load(bad));
    }
}
