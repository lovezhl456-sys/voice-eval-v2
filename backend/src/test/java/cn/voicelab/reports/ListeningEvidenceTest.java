package cn.voicelab.reports;

import cn.voicelab.common.Json;
import cn.voicelab.evaluation.Observation;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

class ListeningEvidenceTest {
    @TempDir Path dir;
    final String job=UUID.randomUUID().toString();
    final Observation result=new Observation("EARLY",null,null,null,3000,0,"","","",List.of(),List.of());
    final Reports.Take run=new Reports.Take("r","B","b","DONE",result,"caller","agent","mix",null);
    final List<Reports.Row> rows=List.of(new Reports.Row("s","题目","SINGLE","abc",null,1,null,run,""));
    private ListeningEvidence.Hint hint(String sha,int ms,String label){
        return new ListeningEvidence.Hint("r","caller",sha,600,430,ms,430,List.of(label),"测试题");
    }
    private ListeningEvidence.Result load(ListeningEvidence.Hint... records)throws Exception{
        var data=new ListeningEvidence.Sheet(1,job,List.of(records));
        Files.writeString(dir.resolve(job+".json"),Json.write(data));
        return ListeningEvidence.read(dir.toString(),job,rows);
    }
    @Test void onlyTheBoundTrackCanGiveAMarker()throws Exception{
        assertEquals("none",ListeningEvidence.read(dir.toString(),job,rows).state());
        var valid=hint("agent",1000,"early");
        assertEquals(valid,load(valid).items().get("r"));
        assertEquals("invalid",load(valid,valid).state());
        for(var wrong:List.of(hint("a",1000,"early"),hint("agent",3000,"ok"),hint("agent",560,"ok"),
                hint("agent",1000,"missing"),hint("agent",1000,"not an issue code"))){
            var rejected=load(wrong);
            assertEquals("partial",rejected.state());
            assertTrue(rejected.items().isEmpty());
        }
        assertEquals("EARLY",result.verdict());
        assertNull(run.review());
    }
    @Test void anInvalidSourceCannotBreakTheReport()throws Exception{
        Files.writeString(dir.resolve(job+".json"),"{");
        assertEquals("invalid",ListeningEvidence.read(dir.toString(),job,rows).state());
        assertEquals("none",ListeningEvidence.read(dir.toString(),"../"+job,rows).state());
        assertEquals("none",ListeningEvidence.read("",job,rows).state());
    }
}
