package cn.voicelab.lab;

import cn.voicelab.audio.Audio;
import cn.voicelab.control.*;
import cn.voicelab.library.Library;
import cn.voicelab.systems.*;
import cn.voicelab.common.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.BooleanSupplier;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.audio.Audio.*;

@Component
class Conversation {
    private final Connections connectors;
    private final Targets targets;
    private final Library library;
    private final ModelRoles roles;
    private final ConcurrentMap<String,Bridge> bridges=new ConcurrentHashMap<>();
    Conversation(Connections connectors,Targets targets,Library library,ModelRoles roles){
        this.connectors=connectors;this.targets=targets;this.library=library;this.roles=roles;
    }
    static final class Bridge{
        private final BlockingQueue<short[]> incoming=new ArrayBlockingQueue<>(60),outgoing=new ArrayBlockingQueue<>(60);
        private final AtomicReference<String> intervention=new AtomicReference<>();
        private volatile boolean end,mute;
        private boolean canPrompt;
        private volatile int ms,left,right;
        private int seq;
        private volatile long contact=System.nanoTime();
        private final Timeline log=new Timeline();
        private final boolean mic;
        Bridge(boolean mic){this.mic=mic;}
        synchronized Object signal(Experiment.Signal packet){
            switch(Objects.toString(packet.action(),"")){
                case "finish"->end=true;
                case "mute"->mute=!mute;
                case "prompt"->{
                    require(canPrompt,"仅内置级联客户支持在运行中更改指令");
                    intervention.set(Problem.label(packet.text(),400,"干预说明"));
                }
                case "audio"->{
                    require(mic&&packet.seq()==seq && packet.pcm()!=null && packet.pcm().length()<=25600,"实时音频序号或长度错误");
                    byte[] raw;
                    try{raw=Base64.getDecoder().decode(packet.pcm());}catch(IllegalArgumentException ex){throw new Problem("音频编码不合法");}
                    require(raw.length>0&&raw.length%640==0,"需上传完整的 20 ms 音频帧");
                    seq++;contact=System.nanoTime();
                    short[] block=unpack(raw);
                    for(int i=0;i<block.length;i+=SAMPLES)offer(incoming,frame(block,i));
                }
                case "monitor"->{}
                default->throw new Problem("未知的现场操作");
            }
            if(Set.of("mute","prompt","finish").contains(packet.action()))log.add("human."+packet.action(),"人工操作");
            var out=new Audio.Track();
            if(packet.action().equals("audio")||(!mic&&packet.action().equals("monitor"))){
                short[] x;
                while((x=outgoing.poll())!=null)out.append(x);
            }
            return Map.of("seq",seq,"ms",ms,"input",left,"output",right,"muted",mute,
                "pcm",Base64.getEncoder().encodeToString(raw(out.samples())),"events",log.events());
        }
        void offer(BlockingQueue<short[]> q,short[] x){
            if(!q.offer(x)){q.poll();q.offer(x);if(mic&&q==incoming)log.add("input.overflow","实时输入缓冲已满，丢弃最旧帧");}
        }
    }
    Object signal(String id,Experiment.Signal packet){
        var bridge=bridges.get(id);
        if(bridge==null)return Map.of("waiting",true);
        return bridge.signal(packet);
    }

    Experiment.Result run(String id,Experiment.Input in,BooleanSupplier stopped)throws Exception{
        boolean mic=in.kind().equals("MIC");
        var bridge=new Bridge(mic);
        var a=new Timeline();var b=new Timeline();int lag;
        var caller=new Audio.Track();var reply=new Audio.Track();
        var ledger=new ArrayList<Map<String,Object>>();
        var updates=new ArrayList<String>();
        String goal=in.goal();
        short[] opener=mic?new short[0]:library.recordings(library.get(in.opener())).get(0);
        var role=in.policy().isBlank()?null:roles.get(in.policy(),"POLICY");
        var policy=Executors.newSingleThreadExecutor(r->{var t=new Thread(r,"dialogue-policy");t.setDaemon(true);return t;});
        Future<String> intention=null;
        boolean simulated=false;
        try(Session customer=mic?null:connectors.open(targets.get(in.customer()),a,goal);
            Session assistant=connectors.open(targets.get(in.assistant()),b,in.instruction());Clock clock=new Clock()){
            bridge.canPrompt=!mic&&targets.get(in.customer()).kind().equals("CASCADE");
            bridges.put(id,bridge);
            short[] down=new short[SAMPLES];
            int consumed=0,requests=0;
            String policyHint="";
            if(mic){
                for(int i=0;i<500&&bridge.incoming.isEmpty()&&!bridge.end;i++){
                    if(stopped.getAsBoolean())throw new CancellationException();
                    Thread.sleep(60);
                }
                require(!bridge.incoming.isEmpty(),"麦克风未送达有效音频，请检查授权");
            }
            bridge.contact=System.nanoTime();
            for(int ms=0;ms<in.seconds()*1000&&!bridge.end;ms+=FRAME_MS){
                clock.tick(ms);
                if(stopped.getAsBoolean())throw new CancellationException();
                if(mic&&System.nanoTime()-bridge.contact>4_000_000_000L)throw new Problem("麦克风连接中断，已停止传输");
                bridge.ms=ms;a.at(ms);b.at(ms);bridge.log.at(ms);
                String text=bridge.intervention.getAndSet(null);
                if(text!=null&&customer!=null){
                    goal=in.goal()+"\n操作员补充："+text;customer.directive(goal);
                    updates.add(text);
                }
                if(intention!=null&&intention.isDone()){
                    policyHint=intention.get();intention=null;updates.add(policyHint);
                    customer.directive(goal+"\n下一步："+policyHint);
                    bridge.log.add("policy.update","已收到下一轮客户策略");
                }
                short[] up;
                if(mic)up=bridge.incoming.poll();
                else{
                    var response=customer.tick(down);
                    up=ms*16<opener.length?frame(opener,ms*16):response;
                }
                if(up==null||bridge.mute)up=new short[SAMPLES];
                down=assistant.tick(up);
                a.check();b.check();caller.append(up);reply.append(down);
                bridge.left=level(up);bridge.right=level(down);
                bridge.offer(bridge.outgoing,mic?down:mix(up,down));
                var events=b.events();
                for(;consumed<events.size();consumed++){
                    var event=events.get(consumed);
                    if(!event.type().equals("answer"))continue;
                    bridge.log.add("assistant.answer",event.text());
                    if(!in.ledger().isBlank()&&event.text().contains(in.ledger())&&!simulated){
                        simulated=true;
                        ledger.add(Map.of("ms",ms,"action","命中模拟条件","value",in.ledger()));
                        bridge.log.add("ledger.match","写入本次模拟记录，未执行真实业务");
                    }
                    if(role!=null&&intention==null&&requests<3){
                        requests++;
                        var body=Map.<String,Object>of("private_goal",goal,"last_answer",event.text(),
                              "previous_intent",policyHint,"mock_ledger",List.copyOf(ledger));
                        intention=policy.submit(()->Problem.label(roles.invoke(role,body).path("intent").asText(),500,"客户意图"));
                    }
                }
            }
            lag=clock.lag();
        }finally{
            bridges.remove(id);policy.shutdownNow();
        }
        var result=new LinkedHashMap<String,Object>();
        result.put("customer",a.events());result.put("assistant",b.events());result.put("events",bridge.log.events());
        result.put("duration",caller.millis());result.put("lag",lag);result.put("intentions",updates);
        result.put("ledger",ledger);
        var actions=bridge.log.events().stream().map(e->e.type()).filter(t->t.startsWith("human.")).toList();
        result.put("assisted",actions.contains("human.prompt"));
        result.put("mutedByUser",actions.contains("human.mute"));
        result.put("endedByUser",actions.contains("human.finish"));
        result.put("answered",Audio.level(reply.samples())>=50);
        require(caller.millis()>0,"通话尚未开始");
        return new Experiment.Result(result,caller.samples(),reply.samples());
    }
}
