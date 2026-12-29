package cn.voicelab.replay.model;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.evaluation.TurnTiming;
import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.cfg.*;
import com.fasterxml.jackson.databind.type.LogicalType;
import java.util.*;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.replay.model.Scene.*;
import static cn.voicelab.replay.model.Scene.Kind.*;

/** 场景和变体进入执行器之前均校验。生成的操作串也受同一资源预算约束。 */
public final class Scenes {
    private Scenes(){}
    public static final int MAX_FRAMES=3000, MAX_EVENTS=4096, MAX_SOURCE=1_440_000, MAX_SEGMENTS=8192;
    public static final int FORMAT=1, GENERATOR=1;
    private static final ObjectMapper STRICT=mapper();
    private static ObjectMapper mapper(){
        var m=new ObjectMapper().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES,
                DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES,DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES,
                DeserializationFeature.FAIL_ON_NUMBERS_FOR_ENUMS).disable(DeserializationFeature.ACCEPT_FLOAT_AS_INT,
                DeserializationFeature.ACCEPT_SINGLE_VALUE_AS_ARRAY);
        for(var t:List.of(LogicalType.Integer,LogicalType.Boolean))
            m.coercionConfigFor(t).setCoercion(CoercionInputShape.String,CoercionAction.Fail)
                .setCoercion(CoercionInputShape.EmptyString,CoercionAction.Fail);
        return m;
    }
    public static Scene parse(JsonNode node){
        require(node!=null&&node.isObject()&&node.path("version").asInt(-1)==FORMAT,"场景版本不支持，请导入合成场景文件");
        Scene scene;
        try{scene=STRICT.treeToValue(node,Scene.class);}
        catch(Exception failure){throw new Problem("场景缺少输入或包含未定义的字段、数字或动作");}
        validate(scene);
        return scene;
    }
    public static Plan plan(Scene scene){
        validate(scene);
        return Variations.apply(scene);
    }
    public static void validate(Scene s){
        require(s!=null&&s.version()==FORMAT&&s.generator()==GENERATOR,"场景或信号生成器版本不支持");
        require(s.protocol()!=null&&s.stop()!=null&&s.rules()!=null&&
                Set.of(TurnTiming.VERSION,TurnTiming.LEGACY).contains(s.rules()),"请核对协议、停止策略和规则版本");
        require(s.frames()>0&&s.limit()>=s.frames()&&s.limit()<=MAX_FRAMES,"总时长须在 1 至 3000 帧，延长采集须预留 1000 帧");
        require(s.cueMs()>=0&&s.cueMs()<=s.frames()*20&&s.cueMs()%20==0,"句末标记须位于输入范围的 20 ms 边界");
        if(s.stop()==Stop.REPLY)require(s.frames()>=10&&s.cueMs()<=s.frames()*20-20,"原接话标记必须落在客户选区内");
        require(s.seed()>=0&&s.seed()<=0x1fffffffffffffL,"随机种子须为非负安全整数");
        require(s.events()!=null&&!s.events().isEmpty()&&s.events().size()<=MAX_EVENTS,"请给出 1 至 4096 个事件");
        require(s.faults()!=null&&s.faults().size()<=32,"异常操作最多 32 项");
        var unique=new HashSet<Integer>();
        for(var event:s.events()){
            require(event!=null&&event.order()>0&&unique.add(event.order()),"事件序号须为不重复的正整数");
        }
        check(s,s.events(),true);
        unique.clear();
        for(var f:s.faults()){
            require(f!=null&&f.effect()!=null&&f.phase()!=null&&f.order()>0&&unique.add(f.order()),"异常缺少动作、位置或顺序重复");
            require(f.generation()>=0&&f.generation()<=4096&&f.fromFrame()>=0&&f.fromFrame()<=f.toFrame()&&
                    f.toFrame()<s.limit()&&f.firstPacket()>=0&&f.lastPacket()>=0&&
                    (f.lastPacket()==0||f.lastPacket()>=f.firstPacket())&&f.lastPacket()<=MAX_EVENTS&&
                    f.firstPacket()<=MAX_EVENTS,"异常的回答、帧或包范围无效");
            require(f.amount()>=0&&f.amount()<=24000&&f.chance()>0&&f.chance()<=100,"强度须在 0–24000，命中率须在 1–100");
            switch(f.effect()){
                case SPLIT,TRIM,DELAY,LATE,JITTER,PAUSE -> require(f.amount()>0,"拆包、截短与延迟类动作的强度须大于 0");
                case CLEAR,ANONYMOUS -> require(s.protocol()!=Protocol.STREAM,"STREAM 不支持匿名消息或整队清空通知，请使用取消");
                case REPLACE -> require(s.protocol()!=Protocol.FISH,"FISH 不支持 replace 消息，请使用取消后新开一代");
                case INTERRUPT,CANCEL -> require(f.generation()>0||s.protocol()!=Protocol.STREAM,"STREAM 撤销须明确选择回答代次");
                default -> { }
            }
        }
    }
    static void check(Scene scene,List<Event> events,boolean initial){
        require(events.size()<=MAX_EVENTS,"展开后超过 4096 个事件");
        int source=0,pieces=0,turn=1,active=0;
        var started=new HashSet<Integer>();
        for(var e:events.stream().sorted(BY_TIME).toList()){
            require(e.kind()!=null&&e.phase()!=null&&e.frame()>=0&&e.frame()<=MAX_FRAMES*2,"事件位置或类型无效");
            require(e.generation()>=0&&e.generation()<=4096&&e.turn()>=1&&e.turn()<=128,"代次或话轮超出范围");
            require(e.signal()!=null&&(e.signal().isEmpty()||e.packet()),"只有音频事件可携带信号参数");
            require(!e.packet()||!e.signal().isEmpty()||e.kind()==BAD_AUDIO,"空包须明示长度为 0 的信号");
            require(!e.alias()&&!e.fragment()||e.packet()&&scene.protocol()==Protocol.FISH,"消息别名和 WebSocket 分片仅用于 FISH 音频");
            for(var g:e.signal()){
                require(g!=null&&g.samples()>=0&&g.samples()<=24000&&g.level()>=-32768&&g.level()<=32767&&
                        g.hz()>=0&&g.hz()<=7900&&g.offset()>=0&&g.offset()<=MAX_SOURCE,"信号的长度、幅值、频率或相位超限");
                source+=g.samples();pieces++;
                require(source<=MAX_SOURCE&&pieces<=MAX_SEGMENTS,"合成源超过 144 万样点或 8192 段上限");
            }
            require(e.samples()<=24000,"单包不能超过 24000 个源样点");
            if(e.kind()==TURN){
                require(e.generation()==0&&e.turn()>turn,"新话轮编号必须递增");
                turn=e.turn();
            }else if(initial)require(e.turn()==turn,"话轮变化前请先插入新话轮事件");
            require(scene.protocol()!=Protocol.FISH||e.kind()!=REPLACE,"FISH 无替换消息，请分开发送撤销和开始");
            require(scene.protocol()!=Protocol.STREAM||e.kind()!=CLEAR,"STREAM 无整队清除消息，请使用取消或替换");
            if(scene.protocol()==Protocol.STREAM&&initial){
                int id=e.generation();
                switch(e.kind()){
                    case START -> {
                        require(id>0&&active==0&&started.add(id)&&started.size()<=64,"STREAM 开始前须结束上一代，编号唯一且最多 64 代");
                        active=id;
                    }
                    case AUDIO,BAD_AUDIO,DONE,CANCEL,REPLACE -> {
                        require(active>0&&id==active,"STREAM 事件 "+e.order()+" 未对应活动回答，请检查开始、结束和先后顺序");
                        if(!e.packet())active=0;
                    }
                    default -> { }
                }
            }
        }
    }
}
