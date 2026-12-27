package cn.voicelab.systems;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import static cn.voicelab.common.Problem.require;

// 一个话轮控制会话绑定同一版工作流。识别和合成保留本机，只有回答环节允许发送文字。
final class LocalCascade {
    static final String BASE="http://127.0.0.1:8790/v1";
    enum Stage {
        ASR("/audio/transcriptions","eval.asr","voice","qwen3-asr"),
        ANSWER("/chat/completions","eval.answer","openai","gpt-5.4-mini-2026-03-17"),
        TTS("/audio/speech","eval.tts","voice","kokoro");

        final String path,workflow,provider,model;
        Stage(String path,String workflow,String provider,String model){
            this.path=path;this.workflow=workflow;this.provider=provider;this.model=model;
        }
        String url(){return BASE+path;}
    }
    private final String base;
    private String version;
    LocalCascade(){this(BASE);}
    LocalCascade(String base){
        var uri=URI.create(base);
        require(base.equals("http://127.0.0.1:"+uri.getPort()+"/v1") && uri.getPort()>=1024 && uri.getPort()<=65535,
                "模型网关仅允许本机回环地址");
        this.base=base;
    }

    static boolean matches(Target.Config c){
        return Stage.ASR.url().equals(c.asr())&&Stage.ANSWER.url().equals(c.answer())&&Stage.TTS.url().equals(c.tts());
    }

    static void validate(Target.Config c){
        require(matches(c)&&Stage.ANSWER.workflow.equals(c.model())&&c.keyRef().isBlank(),
                "本机网关级联须使用三个预设地址和 eval.answer，无需填写凭据");
        require(c.reserve()!=null&&c.reserve().signum()>0,"GPT 文字回答需要设置正数的单通费用预留");
    }

    static String revision(String catalog){
        var rows=Json.parse(catalog).path("data");
        var pending=EnumSet.allOf(Stage.class);
        String version=null;
        for(var row:rows){
            for(var stage:Stage.values()){
                if(!stage.workflow.equals(row.path("id").asText()))continue;
                var rev=row.path("revision");
                require(pending.remove(stage)&&row.path("external").isBoolean()&&row.path("external").asBoolean()==(stage==Stage.ANSWER)
                        &&stage.provider.equals(row.path("provider").asText())&&stage.model.equals(row.path("upstream_model").asText())
                        &&("/v1"+stage.path).equals(row.path("endpoint").asText())&&rev.isIntegralNumber()&&rev.asLong()>0
                        &&(version==null||version.equals(rev.asText())),"本机级联模型或版本已变化，请检查网关工作流");
                version=rev.asText();
            }
        }
        require(pending.isEmpty(),"本机级联工作流未全部启用");
        return version;
    }

    synchronized String pin()throws Exception{
        if(version==null){
            var request=HttpRequest.newBuilder(URI.create(base+"/models")).timeout(Duration.ofSeconds(3)).GET().build();
            var response=HttpSpeech.CLIENT.send(request,HttpResponse.BodyHandlers.ofInputStream());
            try(var in=response.body()){
                require(response.statusCode()==200,"无法读取本机工作流");
                byte[] body=in.readNBytes(1048577);
                require(body.length<=1048576,"本机工作流清单过长");
                version=revision(new String(body,StandardCharsets.UTF_8));
            }
        }
        return version;
    }

    HttpRequest.Builder request(String url)throws Exception{
        for(var stage:Stage.values())if(stage.url().equals(url)){
            String revision=pin();
            return HttpRequest.newBuilder(URI.create(base+stage.path))
                .header("X-Gateway-Expected-Model",stage.model).header("X-Gateway-Expected-Provider",stage.provider)
                .header("X-Gateway-Expected-Revision",revision);
        }
        throw new Problem("未知的级联阶段");
    }

    void receipt(String url,HttpHeaders headers){
        for(var stage:Stage.values())if(stage.url().equals(url)){
            require(stage.workflow.equals(headers.firstValue("X-Gateway-Workflow").orElse(""))
                    &&stage.model.equals(headers.firstValue("X-Gateway-Model").orElse(""))
                    &&stage.provider.equals(headers.firstValue("X-Gateway-Provider").orElse(""))
                    &&version.equals(headers.firstValue("X-Gateway-Revision").orElse("")),
                    "本机级联回执不符，已停止");
            return;
        }
        throw new Problem("未知的级联阶段");
    }

    record Upload(String type,byte[] body){}
    static Upload wav(byte[] wav){
        String boundary="VoiceLab"+UUID.randomUUID().toString().replace("-","");
        var bytes=new ByteArrayOutputStream();
        String head="--"+boundary+"\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n"+Stage.ASR.workflow+"\r\n"
                +"--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"turn.wav\"\r\n"
                +"Content-Type: audio/wav\r\n\r\n";
        bytes.writeBytes(head.getBytes(StandardCharsets.US_ASCII));
        bytes.writeBytes(wav);
        bytes.writeBytes(("\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.US_ASCII));
        return new Upload("multipart/form-data; boundary="+boundary,bytes.toByteArray());
    }
}
