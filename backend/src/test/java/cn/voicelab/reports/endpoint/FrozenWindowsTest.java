package cn.voicelab.reports.endpoint;

import cn.voicelab.common.Json;
import cn.voicelab.library.Sample;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class FrozenWindowsTest {
    private List<FrozenWindows.Window> read(String action,int end,String extras,boolean machine,int from){
        var rule=Json.parse("{\"labelEvent\":{\"v\":1,\"start\":200,\"action\":\""+action+"\",\"end\":"+end+extras+"}}");
        var spec=new Sample.Spec(List.of("hidden"),"hidden","hidden",0,3500,"pcm",rule.toString());
        var item=Json.MAPPER.createObjectNode().put("action",action).put("endMs",300).put("untilMs",900)
                .put("status","timing").put("machine",machine);
        item.putObject("reviewSources").put("timing","assisted");
        return FrozenWindows.extract("s1",1,spec,item,from,"zh-CN");
    }
    @Test void onlyExplicitEndsAndOriginalHumanTimingWindows(){
        var early=read("WAIT",800,",\"requireReply\":true",false,100);
        assertEquals(List.of(new FrozenWindows.Window("s1",1,"zh","assisted","pause",200,600)),early);
        var both=read("WAIT",800,",\"requireReply\":true,\"resumeEnd\":1100",false,100);
        assertEquals(1100,both.get(1).originMs());
        assertEquals("end",read("REPLY",200,"",false,100).getFirst().kind());
        assertTrue(read("WAIT",800,"",true,100).isEmpty());
        assertTrue(read("WAIT",800,"",false,101).isEmpty());
        assertTrue(read("WAIT",799,"",false,100).isEmpty());
        assertFalse(Json.write(both).contains("hidden"));
    }
}
