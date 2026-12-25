package cn.voicelab.labeling;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class MaterialReferencesTest {
    private static MaterialLabels.Voice voice(int i,String family){
        return new MaterialLabels.Voice("m"+i,"题"+i,"humdial",family,String.format("%064x",i),1000);
    }
    @Test void onlyShowUnassignedDistinctTracksAndKeepOrderWithinEachKind(){
        var all=new ArrayList<MaterialLabels.Voice>();
        for(int i=0;i<21;i++)all.add(voice(i,"pause"));
        all.add(voice(8,"wait"));all.add(voice(21,"wait"));
        var known=Set.of(voice(0,"pause").track());
        var pool=MaterialLabels.choose(all,known);
        assertEquals(17,pool.choices().size());
        assertEquals(Map.of("pause",20,"wait",1),pool.counts());
        assertEquals("m1",pool.choices().getFirst().id());
        assertEquals("m21",pool.choices().getLast().id());
    }
    private static ObjectNode example(){
        return (ObjectNode)Json.parse("""
            {"suite":"humdial","language":"zh","family":"shift","clips":[{"hash":"a"}],
             "cn":{"review":false,"recording":"真人场景","reference":{"speech_segments":[
                {"text":"我[break]想问一下。"},{"text":"等一下。"}]}}}
            """);
    }
    private void refuse(ObjectNode input){
        assertThrows(Problem.class,()->MaterialReferences.transcript(input));
    }
    @Test void useOnlyOriginalSpeechTextWithoutOtherPromptFields(){
        var x=example().put("instruction","无关提示").put("title","标题");
        assertEquals("我想问一下。等一下。",MaterialReferences.transcript(x));
        var cn=(ObjectNode)x.path("cn");
        cn.put("recording","真人").putObject("reference").put("txt","天快黑了<COMPLETE>");
        x.put("suite","easyturn").put("family","complete");
        assertEquals("天快黑了",MaterialReferences.transcript(x));
        refuse(x.put("family","incomplete"));
        ((ObjectNode)cn.path("reference")).put("txt","字母 A <INCOMPLETE>");
        cn.put("review",true).put("reason","文本含拉丁字母");
        assertEquals("字母 A",MaterialReferences.transcript(x));
        cn.put("reason","待核");
        refuse(x);
    }
    @Test void malformedMultiPartyOrUnverifiedInputsRemainUnavailable(){
        refuse(example().put("language","en"));
        refuse(example().put("family","pause"));
        refuse(example().put("family","talk_to_others"));
        var x=example();
        ((ObjectNode)x.at("/cn/reference/speech_segments/0")).put("text","未确定[noise]");
        refuse(x);
        x=example();x.putArray("clips").add("a").add("b");refuse(x);
        x=example();((ObjectNode)x.path("cn")).put("recording","未标明");refuse(x);
        x=example();((ObjectNode)x.path("cn")).remove("review");refuse(x);
    }
}
