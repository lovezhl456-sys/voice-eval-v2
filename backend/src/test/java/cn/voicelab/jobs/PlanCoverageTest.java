package cn.voicelab.jobs;

import cn.voicelab.common.Json;
import cn.voicelab.library.InputIdentity;
import cn.voicelab.library.Sample;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PlanCoverageTest {
    private static Sample sample(int i,String clip,String instruction,String wire){
        var spec=new Sample.Spec(List.of(clip),"参考"+i,instruction,0,300,wire,"");
        return new Sample("s"+i,"示例","SINGLE","fp"+i,spec,"USER",null);
    }

    @Test void eightRecordingsBecomeSevenOnlyWhenTheSystemIgnoresInstruction(){
        var samples=new ArrayList<Sample>();
        for(int i=0;i<8;i++)samples.add(sample(i,"clip"+Math.min(i,6),"指令"+i,i==7?"pcmu":"pcm"));
        var direct=PlanCoverage.summarize(samples,"DIRECT",Map.of(),"",0);
        assertEquals(7,direct.plain());
        assertEquals(8,direct.prompted());
        assertEquals(8,direct.instructions());
        assertEquals(Map.of("pcm",7,"pcmu",1),direct.recordedWires());
        assertEquals(Map.of("pcm",8),direct.deliveredWires());
        String response=Json.write(direct);
        for(String privateValue:List.of("clip","fp","参考","指令"))assertFalse(response.contains(privateValue));
        var sameAnswer=sample(99,"clip6","指令6","pcm");
        samples.add(sameAnswer);
        assertEquals(8,PlanCoverage.summarize(samples,"DIRECT",Map.of(),"",0).prompted());
    }

    @Test void priorInputKeyAndEffectiveWireStayCompatible(){
        var s=new Sample.Spec(List.of("one","two"),"a","prompt",80,500,"pcma","");
        assertEquals(Json.digest(List.of(s.clips(),"MULTI",320,"prompt","pcm")),
                InputIdentity.key(s,"MULTI","DIRECT","FISH"));
        assertEquals(Json.digest(List.of(s.clips(),"BARGE",80,"","pcma")),
                InputIdentity.key(s,"BARGE","PHONE","SIP"));
        assertEquals("pcma",InputIdentity.wire(sample(7,"one","","pcm").spec(),"PCMA"));
        assertEquals("pcmu",InputIdentity.wire(sample(7,"one","","pcm").spec(),"PHONE"));
    }

    @Test void unknownOrConflictingLanguagesNeverBecomeChineseByInference(){
        var values=new HashMap<String,Set<String>>();
        PlanCoverage.addLanguage(values,"s1","zh-CN");
        PlanCoverage.addLanguage(values,"s1","zh_Hans");
        PlanCoverage.addLanguage(values,"s1","cmn");
        PlanCoverage.addLanguage(values,"s2","pt");
        PlanCoverage.addLanguage(values,"s2","en");
        PlanCoverage.addLanguage(values,"s3","und");
        var rows=List.of(sample(1,"a","","pcm"),sample(2,"b","","pcm"),sample(3,"c","","pcm"));
        assertEquals(Map.of("s1","zh","s2","","s3",""),
                PlanCoverage.summarize(rows,"DIRECT",values,"",0).languages());
    }
}
