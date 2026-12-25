package cn.voicelab.labeling;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PrelabelEffectsTest {
    private final String hash="f".repeat(64);
    private ObjectNode doc(){
        return Json.MAPPER.createObjectNode().put("split","evaluation").put("allowed",false)
                .put("lang","zh").put("sourceType","upload").put("track",hash);
    }
    private ObjectNode row(){
        var row=Json.MAPPER.createObjectNode().put("id","x").put("revision","1").put("suite","easyturn");
        row.putArray("clips").addObject().put("hash",hash);
        row.putObject("cn").put("number","T01");
        return row;
    }
    @Test void requireASingleExactTrackAndPreserveProvenance(){
        var d=doc();var v=row();var before=d.deepCopy();
        assertEquals(v,PrelabelEffects.original(d,List.of(v)));
        assertEquals(before,d);
        assertThrows(Problem.class,()->PrelabelEffects.original(d,List.of()));
        assertThrows(Problem.class,()->PrelabelEffects.original(d,List.of(v,row().put("id","y"))));
        assertThrows(Problem.class,()->PrelabelEffects.original(d.deepCopy().put("track","b".repeat(64)),List.of(v)));
        for(var bad:List.of(doc().put("other",hash),doc().put("split","train"),doc().put("allowed",true),
                doc().put("lang","id"),doc().put("sourceType","call"),doc().put("sourceType","material")))
            assertThrows(Problem.class,()->PrelabelEffects.original(bad,List.of(v)));
        d.put("sourceType","material").put("source","material:x").putObject("sourceMaterial")
            .put("id","x").put("index",0).put("hash",hash).put("revision","1").put("suite","easyturn").put("number","T01");
        assertEquals(v,PrelabelEffects.original(d,List.of(v,row().put("id","y"))));
        assertThrows(Problem.class,()->PrelabelEffects.original(d,List.of(row().put("revision","2"))));
    }
    @Test void scoreOriginalMachineSegmentsOnlyAndRetainMissingComparisons(){
        ObjectNode a=Json.MAPPER.createObjectNode().put("machine",true).put("startMs",0).put("text","不").put("textCheck","agree");
        ObjectNode b=a.deepCopy().put("startMs",910).put("text","允许。");
        var value=PrelabelEffects.reading("允许",List.of(a,b));
        assertEquals("agree",value.check());assertEquals(1,value.score().edits());assertEquals(2,value.score().length());
        assertEquals(List.of(0,910),value.starts());
        b.remove("textCheck");
        assertEquals("unknown",PrelabelEffects.reading("不允许",List.of(a,b)).check());
        b.put("textCheck","different");
        assertEquals("different",PrelabelEffects.reading("不允许",List.of(a,b)).check());
        assertNull(PrelabelEffects.reading("不允许",List.of(a,b.put("machine",false))));
        assertNull(PrelabelEffects.reading("不允许",List.<JsonNode>of()));
        assertNull(PrelabelEffects.reading("允许",List.of(a.put("text","。"))));
        var year=PrelabelEffects.reading("2024 年",List.of(a.put("text","二零二四年。")));
        assertTrue(year.notation());assertEquals(4,year.score().edits());
        assertFalse(PrelabelEffects.reading("84",List.of(a.put("text","八十四"))).notation());
    }
}
