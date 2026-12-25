package cn.voicelab.systems;

import cn.voicelab.audio.LocalSpeech;
import cn.voicelab.common.*;
import java.util.*;
import java.util.function.BooleanSupplier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

// 既有本机处理器的整段识别。登记时固定环境摘要，执行时由实际加载模型的进程再次核对。
@Service
public final class LocalRecognition {
    private final LocalSpeech speech;
    private final JdbcTemplate db;
    private static final short[] EMPTY=new short[0];
    private record Profiles(String qwen,String sense,String senseSplit){}
    static final Set<String> MODELS=Set.of("qwen","sense","senseSplit");
    public record Profile(String model,String name,String revision,String digest){}
    public record Span(int start,int end){}
    public record Transcript(String revision,String text,int millis,Integer loadMs,List<Span> windows){}
    public LocalRecognition(LocalSpeech speech,JdbcTemplate db){this.speech=speech;this.db=db;}
    public boolean available(){return speech.available();}
    public List<Profile> profiles(){
        var info=speech.exchange(Map.of("op","profiles"),EMPTY,EMPTY,()->false,in->in.next(Profiles.class));
        var list=new ArrayList<Profile>();
        add(list,"qwen","本机识别 · Qwen3-ASR",info.qwen());
        add(list,"sense","本机识别 · SenseVoice",info.sense());
        add(list,"senseSplit","本机识别 · SenseVoice 长静音分段",info.senseSplit());
        require(!list.isEmpty(),"没有可用的本机识别器，请检查离线模型和依赖");
        return list;
    }
    private static void add(List<Profile> list,String model,String name,String key){
        if(key==null)return;
        require(key.matches("[0-9a-f]{64}"),"本机识别器的版本摘要无效");
        list.add(new Profile(model,name,key.substring(0,12),key));
    }
    Profile verify(String model,String revision){
        return profiles().stream().filter(p->p.model().equals(model)&&p.digest().equals(revision))
                .findFirst().orElseThrow(()->new Problem(409,"本机识别器或权重已变化，请重新登记并选择当前版本"));
    }
    static void configuration(Target.Config config){
        require(MODELS.contains(config.model())&&config.asr().matches("[0-9a-f]{64}")
                &&config.answer().isEmpty()&&config.tts().isEmpty()&&config.voice().isEmpty()&&config.keyRef().isEmpty()
                &&config.reserve().signum()==0&&!config.prefetch()&&!config.semantic(),"本机识别仅使用登记的离线模型，不接受其他服务或参数");
    }
    // 确认分段从未略过弱声，也没有重叠发送、倒序或丢掉任一非零样点。
    static void checkWindows(short[] clip,List<Span> spans){
        require(spans!=null&&spans.size()<=101,"未返回有效的分段依据");
        int at=0;
        for(var s:spans){
            require(s!=null&&s.start()>=at&&s.end()>s.start()&&s.end()<=clip.length/16,"分段超出原声范围");
            if(at>0||s.start()>0)gap(clip,at,s.start());
            at=s.end();
        }
        if(spans.isEmpty())silence(clip,0,clip.length);
        else if(at*16<clip.length)gap(clip,at,clip.length/16);
    }
    private static void gap(short[] clip,int from,int to){
        int left=from==0?0:from-240,right=to==clip.length/16?to:to+240;
        require(left>=0&&right<=clip.length/16&&right-left>=1200,"分段间隔不符合长静音规则");
        silence(clip,left*16,right*16);
    }
    private static void silence(short[] clip,int from,int to){
        for(int i=from;i<to;i++)require(clip[i]==0,"分段出现遗漏的非静音样点，请检查处理器");
    }
    public Transcript recognize(Target target,String sampleId,short[] clip,String group,boolean more,BooleanSupplier stopped){
        require(target.localAsr()&&target.enabled(),"请核对本机识别版本");
        var config=target.config();
        configuration(config);
        var languages=db.queryForList("""
                SELECT DISTINCT a.payload->>'$.lang' FROM vl_label_case c
                JOIN vl_annotation a ON a.id=c.annotation_id AND a.version=c.version
                WHERE c.sample_id=? AND a.kind='annotation'
                """,String.class,sampleId);
        require(languages.size()==1&&languages.getFirst()!=null&&languages.getFirst().matches("[a-zA-Z-]{2,15}"),
                "未找到唯一的原标注语种，请核对来源");
        return transcribe(config.model(),config.asr(),languages.getFirst(),clip,Json.digest(List.of("asr",group)),more,stopped);
    }
    // 回答核对只接收服务端验过的单轨，不从被测目标、报告文字或参考答案推导转写。
    public Transcript recorded(String model,String revision,String language,short[] pcm,boolean more,BooleanSupplier stopped){
        require("qwen".equals(model)||"sense".equals(model),"回答复核须使用整段识别版本");
        require(language!=null&&language.matches("[a-zA-Z-]{2,15}")&&revision!=null&&revision.matches("[0-9a-f]{64}")
            &&pcm.length>=16&&pcm.length<=120000*16&&pcm.length%16==0,"请检查录音、语种和本机识别器");
        return transcribe(model,revision,language,pcm,Json.digest(List.of("answer-audio",revision)),more,stopped);
    }
    private Transcript transcribe(String model,String revision,String language,short[] clip,String group,
                                  boolean more,BooleanSupplier stopped){
        var message=Map.of("op","recognize","model",model,"revision",revision,
                "lang",language,"group",group,"more",more);
        var transcript=speech.exchange(message,clip,EMPTY,stopped,in->in.next(Transcript.class));
        require(revision.equals(transcript.revision()),"本机识别器与已登记版本不一致，请重新登记");
        require(transcript.text()!=null&&transcript.text().length()<=8000&&transcript.millis()>=0
                &&transcript.loadMs()!=null&&transcript.loadMs()>=0,"本机识别结果无效，请核对处理器版本");
        if("senseSplit".equals(model)){
            checkWindows(clip,transcript.windows());
            require(!transcript.windows().isEmpty()||transcript.text().isBlank(),"静音选区不应产生文字");
        }else require(transcript.windows()!=null&&transcript.windows().isEmpty(),"整段识别不得改用分段输入");
        return transcript;
    }
}
