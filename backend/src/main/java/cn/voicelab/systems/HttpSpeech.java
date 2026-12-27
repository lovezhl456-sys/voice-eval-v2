package cn.voicelab.systems;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.*;
import cn.voicelab.control.*;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.function.Consumer;

final class HttpSpeech implements Speech, Recognition {
    static final HttpClient CLIENT=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4))
            .followRedirects(HttpClient.Redirect.NEVER).proxy(HttpClient.Builder.NO_PROXY).build();
    private final Target target;

    private final Timeline log;
    private final LocalCascade gateway;
    HttpSpeech(Target target,Timeline log){
        this(target,log,LocalCascade.matches(target.config())?new LocalCascade():null);
    }
    HttpSpeech(Target target,Timeline log,LocalCascade gateway){
        this.target=target;this.log=log;this.gateway=gateway;
        if(gateway!=null)LocalCascade.validate(target.config());
    }

    @Override public Reply respond(short[] speech,List<Message> history,String instruction,Consumer<Timeline.Event> progress)
            throws Exception {
        var c=target.config();
        if(target.kind().equals("ECHO")) {
            progress.accept(new Timeline.Event(0,"echo","回送本轮声音，不做语义识别"));
            return new Reply("","",speech);
        }
        if(target.kind().equals("WAV"))
            return new Reply("","",Audio.decode(post(c.answer(),"audio/wav",Audio.wav(speech),true,"整段语音")));
        String text=recognize(speech).text();
        progress.accept(new Timeline.Event(0,"asr.final",text));
        String answer=answer(text,history,instruction);
        progress.accept(new Timeline.Event(0,"answer",answer));
        return new Reply(text,answer,synthesize(answer));
    }

    public Segment recognize(short[] voice)throws Exception{
        var wav=Audio.wav(voice);
        var upload=gateway==null?new LocalCascade.Upload("audio/wav",wav):LocalCascade.wav(wav);
        var raw=post(target.config().asr(),upload.type(),upload.body(),false,"语音识别");
        var probability=Json.parse(new String(raw,StandardCharsets.UTF_8)).path("end_probability");
        return new Segment(readText(raw),probability.isNumber()?probability.asDouble():null);
    }
    public String answer(String text,List<Message> history,String instruction)throws Exception{
        var c=target.config();
        var messages=new ArrayList<Map<String,String>>();
        if(!instruction.isBlank()) messages.add(Map.of("role","system","content",instruction));
        for(var h:history) messages.add(Map.of("role",h.role(),"content",h.text()));
        messages.add(Map.of("role","user","content",text));
        var body=gateway==null ? Map.of("model",c.model(),"messages",messages,"stream",false,"max_tokens",240)
                : Map.of("model",c.model(),"messages",messages,"stream",false,"max_completion_tokens",240,
                         "reasoning_effort","none","store",false);
        return readText(post(c.answer(),"application/json",json(body),false,"回答生成"));
    }
    public short[] synthesize(String answer)throws Exception{
        var c=target.config();
        var body=gateway==null?Map.of("text",answer,"voice",c.voice()):
            Map.of("model",LocalCascade.Stage.TTS.workflow,"input",answer,"voice",c.voice(),"response_format","wav");
        byte[] wav=post(c.tts(),"application/json",json(body),true,"语音合成");
        return Audio.decode(wav);
    }

    private static byte[] json(Object body) {return Json.write(body).getBytes(StandardCharsets.UTF_8);}
    private static String readText(byte[] body) {
        var n=Json.parse(new String(body,StandardCharsets.UTF_8));
        String s=n.path("text").asText(n.path("choices").path(0).path("message").path("content").asText("")).strip();
        Problem.require(!s.isBlank() && s.length()<=2000,"服务返回空文本或超过 2000 字");
        return s;
    }

    private byte[] post(String url,String type,byte[] body,boolean audio,String step) throws Exception {
        if(Thread.interrupted())throw new InterruptedException();
        var builder=(gateway==null?HttpRequest.newBuilder(URI.create(url)):gateway.request(url)).timeout(Duration.ofSeconds(20))
                .header("Content-Type",type).header("Accept",audio?"audio/wav":"application/json");
        var c=target.config();
        if(gateway==null && !c.keyRef().isBlank() && url.equals(c.answer()))
            builder.header("Authorization","Bearer "+System.getenv(c.keyRef()));
        String stage=switch(step){
            case "语音识别" -> "asr";
            case "回答生成" -> "answer";
            case "语音合成" -> "tts";
            default -> "wav";
        };
        // 本协议为整段响应。记录从发送到完整读回的耗时，不将其当作流式首包。
        var measurement=log.trace.start(stage.equals("answer")?"llm":stage,"http");
        boolean completed=false;
        long start=System.nanoTime();
        try{
            var response=CLIENT.send(builder.POST(HttpRequest.BodyPublishers.ofByteArray(body)).build(),
                    HttpResponse.BodyHandlers.ofInputStream());
            try(var in=response.body()) {
                Problem.require(response.statusCode()==200,step+"服务返回 HTTP "+response.statusCode());
                if(gateway!=null)gateway.receipt(url,response.headers());
                int limit=audio ? 16*1024*1024 : 128*1024;
                byte[] bytes=in.readNBytes(limit+1);
                Problem.require(bytes.length<=limit,step+"返回内容过大");
                completed=true;
                long elapsed=System.nanoTime()-start;
                log.trace.finish(measurement,true);
                log.add("metric."+stage,Long.toString(elapsed/1000000));
                return bytes;
            }
        }finally{
            if(!completed)log.trace.finish(measurement,false);
        }
    }
}
