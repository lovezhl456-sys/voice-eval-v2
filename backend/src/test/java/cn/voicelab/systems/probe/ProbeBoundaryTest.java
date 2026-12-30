package cn.voicelab.systems.probe;

import cn.voicelab.common.*;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;

class ProbeBoundaryTest {
    @Test void strictRoute(){
        assertEquals(OutboundRoute.destination("192.0.2.35",5060,"3101"),OutboundRoute.parse("sip:3101@192.0.2.35:5060"));
        assertEquals("",OutboundRoute.parse("sip:192.0.2.35:5060").extension());
        for(String bad:List.of("sip:3101:pw@192.0.2.35:5060","sips:3101@192.0.2.35:5060","sip:192.0.2.35:5060;transport=tcp",
          "sip:192.0.2.35:5060?Route=xxx","sip:192.0.2.35:0","sip:192.0.2.35:65536","sip:224.0.1.1:5060","sip:1.2.3.4:1.5",
          "sip:1.2.3.4:5060\r\nRoute: sip:x"))assertThrows(Problem.class,()->OutboundRoute.parse(bad));
    }
    @Test void splitAddressRequiresTwoPermissions(){
        var fields=new OutboundRoute.Fields("分离端","隔离","127.0.0.2",65000,"11","SIP_UDP","PCMA","127.0.0.1",true,null,0,null);
        var target=OutboundRoute.normalize("split",1,fields,null);
        var line=new OutboundRoute.Line("回环","127.0.0.1","127.0.0.1",50000,"lab",5000,180000,20,"");
        assertTrue(new ProbeRoutes(null,line,java.util.Set.of("127.0.0.2:65000"),"").blocked(target).contains("媒体"));
        assertEquals("",new ProbeRoutes(null,line,java.util.Set.of("127.0.0.2:65000","127.0.0.1"),"").blocked(target));
    }
    @Test void lineIdentitiesUseADeploymentRevision(){
        var first=new OutboundRoute.Line("本机","127.0.0.1","127.0.0.1",51800,"9909",1500,180000,20,"policy");
        String valid="""
            [{"name":"分机 2","caller":"8812","rtpPort":51822,"enabled":true}]
            """;
        var lines=new ProbeLines(first,valid);
        assertEquals(2,lines.all().size());
        assertEquals(first,lines.get(""));
        var second=lines.all().entrySet().stream().filter(e->!e.getValue().equals(first)).findFirst().orElseThrow();
        assertEquals("8812",second.getValue().caller());
        assertNull(new ProbeLines(first,valid.replace("true","false")).get(second.getKey()));
        assertNull(new ProbeLines(first,valid.replace("8812","8870")).get(second.getKey()));
        for(var bad:List.of("51821","51800","51798","0","65536","5000.4"))
            assertThrows(Problem.class,()->new ProbeLines(first,valid.replace("51822",bad)));
    }
    @Test void rejectInstructionsAndUntrustedFields(){
        String ok="{\"title\":\"预约\",\"steps\":[{\"text\":\"明天能改期吗\",\"gapMs\":5000}]}";
        assertEquals(5000,ProbeStudio.validate(Json.parse(ok)).steps().getFirst().gapMs());
        for(String bad:List.of("等对方说完再说","立即拨打","sip:123@127.0.0.1:5060","启用计划","根据对方回答调整下一句"))
            assertThrows(Problem.class,()->ProbeStudio.validate(Json.parse(ok.replace("明天能改期吗",bad))));
        for(String extra:List.of("ip","dial","command","target","audio","user","planId","next","enabled","requestKey"))
            assertThrows(Problem.class,()->ProbeStudio.validate(Json.parse(ok.replace("\"steps\"","\""+extra+"\":true,\"steps\""))));
        assertThrows(Problem.class,()->ProbeStudio.validate(Json.parse(ok.replace("5000","101"))));
    }
}
