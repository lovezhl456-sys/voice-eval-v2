package cn.voicelab.systems;

import org.junit.jupiter.api.Test;
import java.math.BigDecimal;
import static org.junit.jupiter.api.Assertions.*;

class TargetDirectoryTest {
    private final Targets directory=new Targets(null,"","",null);
    private Target version(String kind,int port){
        var config=new Target.Config("","tcp://127.0.0.1:"+port,"","agent","","",
                420,120,200,1200,BigDecimal.ZERO);
        return new Target("system","同名系统","r1",kind,config,true);
    }

    @Test void identifyRoutesWithoutExposingConnectionToVisitors(){
        var main=version("STREAM",21675);
        var visitor=directory.view(main,false);
        assertEquals("JAVA_ATD",visitor.get("voiceRoute"));
        assertFalse(visitor.containsKey("config"));
        assertEquals(main.config(),directory.view(main,true).get("config"));
        assertEquals("GPT_LIVE",directory.view(version("STREAM",21676),false).get("voiceRoute"));
        assertFalse(directory.view(version("STREAM",21000),false).containsKey("voiceRoute"));
        assertFalse(directory.view(version("ECHO",21675),true).containsKey("voiceRoute"));
    }
}
