package cn.voicelab.replay.engine;

import cn.voicelab.audio.PlayoutMeter;
import cn.voicelab.common.Problem;
import cn.voicelab.control.Timeline;
import cn.voicelab.evaluation.ControlledPlayback;
import cn.voicelab.replay.model.*;
import cn.voicelab.systems.OfflineReplies;
import java.util.*;
import java.util.function.BooleanSupplier;
import static cn.voicelab.replay.model.Scene.*;
import static cn.voicelab.common.Problem.require;

/** 每次从空前缀重建。没有网络、睡眠、真实目标和模型连接。 */
public final class VirtualReplay {
    private VirtualReplay(){}
    public static Trial run(Scene scene){
        return run(scene,()->false,Journal.CAPACITY);
    }
    public static Trial run(Scene scene,BooleanSupplier stop,int limit){
        Plan plan=Scenes.plan(scene);
        var messages=Wire.prepare(scene.protocol(),plan.actual());
        var observer=new Journal(messages,false,limit);
        var log=new Timeline(s->{},observer);
        var protocol=PlayoutMeter.Transport.valueOf(scene.protocol().name());
        log.trace.observe("direct");log.trace.measurePlayout(protocol);
        observer.attach(log.trace.playout());
        if(messages.stream().anyMatch(m->m.delivery().event().kind()==Kind.HANDSHAKE_FAIL)){
            var pcm=new short[0];
            return new Trial(observer.finish(plan,null,pcm,null,"HANDSHAKE"),pcm,pcm);
        }
        var feed=new QueueFeed(log,observer,messages);
        var session=new OfflineReplies(log,protocol,feed);
        feed.session=session;
        var clock=new VirtualClock(frame->feed.apply(frame,Phase.AFTER));
        var tape=ControlledPlayback.run(Signals.sample(scene),Signals.caller(scene),scene.rules(),log,session,clock,stop);
        var result=tape.observation();
        String failure=result.error().isBlank()?feed.noClose?"NO_CLOSE":"":feed.error;
        return new Trial(observer.finish(plan,result,tape.assistant(),null,failure),tape.caller(),tape.assistant());
    }

    /** 把实际接收的媒体帧与阶段回灌到一个新场景，保留原信号，不把发包计划冒充接收顺序。 */
    public static Scene received(Scene original,Trial.Detail actual){
        require(actual.version()==1&&Set.of("PROTOCOL","QUEUE").contains(actual.summary().scope())&&actual.summary().omitted()==0,
                "来源缺少完整接收过程，不能原样重放");
        List<Event> events=new ArrayList<>();
        for(var entry:actual.received())events.add(entry.event().numbered(events.size()+1));
        require(!events.isEmpty(),"没有可核实的接收前缀");
        var next=original.recorded(events);
        Scenes.validate(next);
        return next;
    }

    private static final class QueueFeed implements OfflineReplies.Feed {
        private final Timeline log;
        private final Journal journal;
        private final List<Wire.Message> input;
        private OfflineReplies session;
        private String error="PROTOCOL";
        private boolean noClose;
        private int offset;
        QueueFeed(Timeline log,Journal journal,List<Wire.Message> input){
            this.log=log;this.journal=journal;this.input=input;
        }
        public void before(int frame){apply(frame,Phase.BEFORE);}
        public void inFlight(int frame){apply(frame,Phase.IN_FLIGHT);}
        void apply(int frame,Phase phase){
            while(offset<input.size()){
                var message=input.get(offset);
                var item=message.delivery();
                Event e=item.event();
                if(e.frame()!=frame||e.phase()!=phase)return;
                offset++;
                boolean ok=false;
                try{
                    switch(e.kind()){
                        case TURN -> log.trace.input(e.turn());
                        case NO_CLOSE -> noClose=true;
                        case DISCONNECT -> {error="DISCONNECT";throw new Problem("模拟连接中断");}
                        default -> session.accept(message.body(),message.normalized());
                    }
                    ok=true;
                }catch(Problem failure){
                    if(e.kind()==Kind.BAD_AUDIO)error="MALFORMED";
                    if(failure.getMessage().contains("积压"))error="CAPACITY";
                    throw failure;
                }finally{journal.virtual(item,ok);}
            }
        }
    }
}
