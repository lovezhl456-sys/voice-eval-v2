package cn.voicelab.answers.semantics;

import cn.voicelab.answers.JudgeReceipt;
import cn.voicelab.audio.LocalSpeech;
import cn.voicelab.labeling.semantic.SemanticInput.*;
import org.springframework.stereotype.Component;
import org.springframework.beans.factory.annotation.Value;
import java.util.*;
import java.util.function.BooleanSupplier;
import static cn.voicelab.common.Problem.require;

@Component
final class SemanticEngine {
    private final LocalSpeech processor;
    private static final short[] EMPTY={};
    SemanticEngine(@Value("${VOICE_ANSWER_SOCKET:}") String socket){processor=new LocalSpeech(socket);}
    record Profile(String revision){}
    record Result(String revision,String state,SemanticRules.Draft draft,
                  int inputTokens,int outputTokens,int cachedTokens,int writtenTokens){
        long cost(){
            if(Set.of("GUARDED","BUSY","BUDGET").contains(state)){
                require(inputTokens==0&&outputTokens==0&&cachedTokens==0&&writtenTokens==0,"转写拦截回执异常");
                return 0;
            }
            return JudgeReceipt.cost(inputTokens,outputTokens,cachedTokens,writtenTokens);
        }
    }
    String version(){
        require(processor.available(),"Astra 处理器未连接，仍可人工填写并转题");
        var profile=processor.exchange(Map.of("op","label-profile"),EMPTY,EMPTY,()->false,in->in.next(Profile.class));
        require(profile.revision()!=null&&profile.revision().matches("[a-f0-9]{64}"),"请检查 Astra 绑定与版本");
        return profile.revision();
    }
    Result run(Source x,String version,BooleanSupplier stop){
        require(x.blocked().isEmpty(),"选区内转写暂不可用");
        var req=Map.of("op","label-draft","revision",version,"passages",x.passages().stream().map(Passage::text).toList());
        var out=processor.exchange(req,EMPTY,EMPTY,stop,in->in.next(Result.class),65);
        require(version.equals(out.revision())&&Set.of("DONE","INVALID","GUARDED","BUSY","BUDGET").contains(out.state()),"未获得匹配的标注回执");
        out.cost();
        return out;
    }
}
