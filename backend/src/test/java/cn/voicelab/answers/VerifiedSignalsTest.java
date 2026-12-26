package cn.voicelab.answers;

import cn.voicelab.answers.AnswerSources.*;
import cn.voicelab.library.Sample;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import static org.junit.jupiter.api.Assertions.*;

class VerifiedSignalsTest {
    private final Set<String> intact=new HashSet<>(List.of("caller","assistant"));
    private final VerifiedSignals signals=new VerifiedSignals(new JdbcTemplate(){
        @Override public <T> List<T> queryForList(String sql,Class<T> type,Object... args){
            assertTrue(sql.contains("SHA2(wav,256)=id"));
            return Arrays.stream(args).filter(intact::contains).map(type::cast).toList();
        }
    });

    private Input input(String clip,int length,boolean permitted){
        var spec=new Sample.Spec(List.of(clip),"","",0,1000,"","");
        return new Input("run","sample","fp",spec,"zh",new Source("source",1,1,0,1000),
                "DONE","caller","assistant","mixed",length,false,permitted,"");
    }

    private void remember(Input input){
        Signal quiet=Signal.of(new short[320]);
        signals.remember(input,new Scan("run","sample",input.source(),"REPLY",true,false,"",
                1000,2000,quiet,quiet,"NO_AUDIO",false,"proof",false,""));
    }

    @Test void missingOrCorruptTrackCannotReusePreviousMeasurement(){
        Input input=input("clip",2000,true);
        remember(input);
        assertTrue(signals.verified(List.of(input)).containsKey("run"));
        intact.remove("assistant");
        assertTrue(signals.verified(List.of(input)).isEmpty());
    }

    @Test void respectNewClipLengthAndPermissionEvenWithTheSameRunId(){
        remember(input("clip",2000,true));
        assertTrue(signals.verified(List.of(input("changed",2000,true))).isEmpty());
        assertTrue(signals.verified(List.of(input("clip",2100,true))).isEmpty());
        assertTrue(signals.verified(List.of(input("clip",2000,false))).isEmpty());
        assertTrue(signals.verified(Arrays.asList(null,input("clip",2000,true))).containsKey("run"));
    }
}
