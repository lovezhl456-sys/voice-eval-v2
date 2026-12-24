package cn.voicelab.lab;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import cn.voicelab.systems.ModelRoles;
import java.util.*;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

@Component
class ListeningJudge {
    private final SourceAudio source;
    private final ModelRoles roles;
    ListeningJudge(SourceAudio source,ModelRoles roles){this.source=source;this.roles=roles;}

    Experiment.Result evaluate(Experiment.Input in)throws Exception{
        var t=source.read(in.source(),in.fromMs(),in.toMs());
        var report=new LinkedHashMap<String,Object>();
        report.put("digest",t.hash());report.put("scope",t.scope());report.put("start",t.start());report.put("end",t.end());
        report.put("rubric",in.rubric());
        int overlap=0,answerMs=0,callerMs=0;
        List<Map<String,Object>> evidence=new ArrayList<>();
        for(int i=0;i<t.mix().length;i+=320){
            boolean user=Audio.level(Audio.frame(t.caller(),i))>=90;
            boolean reply=Audio.level(Audio.frame(t.assistant(),i))>=90;
            if(user)callerMs+=20;
            if(reply)answerMs+=20;
            if(user&&reply){
                if((overlap==0||i/16>overlap+400)&&evidence.size()<20)
                    evidence.add(Map.of("atMs",i/16,"text","双方同时有声，需复听区分附和与打断"));
                overlap=i/16+20;
            }
        }
        report.put("callerMs",callerMs);report.put("answerMs",answerMs);
        if(answerMs==0){
            report.put("decision","未检测到助手发声");report.put("sent",false);
        }else if(in.judge().isBlank()){
            report.put("decision","仅声学检测，内容待人工复核");report.put("sent",false);
        }else{
            var role=roles.get(in.judge(),"JUDGE");
            var result=roles.invoke(role,Map.of("rubric",in.rubric(),"duration_ms",t.end()-t.start(),
                "audio",Map.of("mixed",encode(t.mix()),"caller",encode(t.caller()),"assistant",encode(t.assistant())),
                "format","wav/pcm16","timebase","relative_ms"));
            String decision=result.path("decision").asText();
            require(Set.of("PASS","FAIL","UNKNOWN").contains(decision),"裁判未给出有效结论");
            var score=result.path("score");var confidence=result.path("confidence");
            require(score.isNumber()&&score.asDouble()>=0&&score.asDouble()<=100&&confidence.isNumber()&&
                confidence.asDouble()>=0&&confidence.asDouble()<=1,"请核对裁判分数与置信度");
            var markers=result.path("evidence");
            require(markers.isArray() && markers.size()>=1 && markers.size()<=40,"未收到有效听评证据");
            for(var point:markers){
                var at=point.path("at_ms");
                require(at.isIntegralNumber() && at.asLong()>=0 && at.asLong()<t.end()-t.start(),"裁判证据超出授权片段");
                evidence.add(Map.of("atMs",at.asInt(),"text",Problem.label(point.path("text").asText(),500,"证据")));
            }
            report.put("decision",decision);report.put("score",score.asDouble());report.put("sent",true);
            report.put("confidence",confidence.asDouble());report.put("judge",role.name()+" · "+role.revision());
        }
        report.put("evidence",evidence);
        return new Experiment.Result(report,t.caller(),t.assistant());
    }
    private static String encode(short[] audio){return Base64.getEncoder().encodeToString(Audio.wav(audio));}
}
