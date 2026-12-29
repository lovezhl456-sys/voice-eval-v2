package cn.voicelab.replay.model;

import cn.voicelab.common.Json;
import java.util.*;
import static cn.voicelab.replay.model.Scene.*;
import static cn.voicelab.replay.model.Scene.Kind.*;
import static cn.voicelab.common.Problem.require;

/** 先按显式序号编排异常，再按媒体位置和编排后的顺序生成投递表。包号一直指向原始输入。 */
final class Variations {
    private Variations(){}
    private record Piece(int packet,Event event) {
        Piece with(Event e){return new Piece(packet,e);}
    }
    static Plan apply(Scene scene){
        List<Piece> input=new ArrayList<>();
        int packet=0;
        for(Event e:scene.events().stream().sorted(BY_TIME).toList())input.add(new Piece(e.packet()?++packet:0,e));
        var original=sequence(input);
        var notes=new ArrayList<String>();
        var random=new SplittableRandom(scene.seed());
        for(Fault f:scene.faults().stream().sorted(Comparator.comparingInt(Fault::order)).toList()){
            input=transform(input,f,random.split(),notes);
            Scenes.check(scene,input.stream().map(Piece::event).toList(),false);
        }
        var actual=sequence(input);
        int source=0;
        Set<String> limits=new LinkedHashSet<>();
        if(scene.protocol()==Protocol.QUEUE)limits.add("仅有归一化队列操作，不能还原协议");
        for(var op:actual){
            var e=op.event();
            source+=e.samples();
            if(e.phase()!=Phase.BEFORE)limits.add("网络不能保证取帧与写入之间的执行顺序，请用虚拟模式");
            if(e.kind()==TURN)limits.add("本机回环仅生成单段客户声音，话轮切换请用虚拟模式");
            if(e.kind()==NO_CLOSE&&scene.protocol()==Protocol.STREAM)limits.add("STREAM 没有会话关闭确认消息");
        }
        return new Plan(original,actual,List.copyOf(notes),scene.limit(),source,scene.identity(),Json.digest(actual),List.copyOf(limits));
    }
    private static List<Delivery> sequence(List<Piece> input){
        var out=new ArrayList<Delivery>(input.size());
        for(var item:input)out.add(new Delivery(out.size()+1,item.packet,item.event));
        return List.copyOf(out);
    }
    private static boolean selected(Piece p,Fault f){
        Event e=p.event;
        return e.packet()&&(f.generation()==0||f.generation()==e.generation())&&
            e.frame()>=f.fromFrame()&&e.frame()<=f.toFrame()&&p.packet>=f.firstPacket()&&
            (f.lastPacket()==0||p.packet<=f.lastPacket());
    }
    private static List<Piece> transform(List<Piece> source,Fault f,SplittableRandom random,List<String> notes){
        var out=new ArrayList<Piece>();
        int hits=0;
        Kind addition=switch(f.effect()){
            case INTERRUPT,CANCEL -> CANCEL;
            case REPLACE -> REPLACE;
            case CLEAR -> CLEAR;
            case DISCONNECT -> DISCONNECT;
            case NO_CLOSE -> NO_CLOSE;
            case HANDSHAKE_FAIL -> HANDSHAKE_FAIL;
            default -> null;
        };
        if(addition!=null){
            out.addAll(source);
            if(random.nextInt(100)<f.chance()){
                int turn=1;
                for(var p:source)if(p.event.frame()<=f.fromFrame()&&p.event.kind()==TURN)turn=p.event.turn();
                out.add(new Piece(0,new Event(0,f.fromFrame(),f.phase(),addition,f.generation(),turn,List.of(),false,false)));
                hits++;
            }
        }else{
            int last=-1;
            for(var p:source){
                var e=p.event;
                if(!selected(p,f)||random.nextInt(100)>=f.chance()){
                    out.add(p);continue;
                }
                hits++;
                switch(f.effect()){
                    case SPLIT -> {
                        int cut=f.amount();
                        require(cut>0&&cut<e.samples(),"拆分位置必须在所选音频包内部");
                        out.add(p.with(slice(e,0,cut)));out.add(p.with(slice(e,cut,e.samples())));
                    }
                    case MERGE,SWAP -> {
                        if(last<0){last=out.size();out.add(p);}
                        else{
                            var first=out.get(last);
                            var a=first.event;
                            if(f.effect()==Effect.MERGE){
                                require(last==out.size()-1&&a.generation()==e.generation()&&a.turn()==e.turn(),
                                        "合包须选择同一代相邻的两个包，不能跨越其他事件");
                                var parts=new ArrayList<>(a.signal());parts.addAll(e.signal());
                                out.set(last,first.with(a.withSignal(parts)));
                            }else{
                                out.set(last,p.with(e.moved(a.frame(),a.phase())));
                                out.add(first.with(a.moved(e.frame(),e.phase())));
                            }
                            last=-1;
                        }
                    }
                    case TRIM -> {
                        require(f.amount()<=e.samples(),"截短量不能超过原包长度");
                        out.add(p.with(slice(e,0,e.samples()-f.amount())));
                    }
                    case SILENCE,EMPTY -> out.add(p.with(e.withSignal(List.of(
                            new Signal(f.effect()==Effect.EMPTY?0:e.samples(),0,0,0)))));
                    case JITTER,DELAY,LATE,PAUSE,BURST,MIX -> {
                        int at=switch(f.effect()){
                            case JITTER -> Math.max(0,e.frame()+random.nextInt(-f.amount(),f.amount()+1));
                            case BURST -> f.fromFrame();
                            case PAUSE -> Math.max(e.frame(),f.fromFrame()+f.amount());
                            case MIX -> Math.max(0,e.frame()-f.amount());
                            default -> e.frame()+f.amount();
                        };
                        out.add(p.with(e.moved(at,f.phase())));
                    }
                    case DROP -> { }
                    case DUPLICATE -> {
                        out.add(p);
                        out.add(p.with(e.moved(e.frame()+f.amount(),f.phase())));
                    }
                    case ANONYMOUS -> out.add(p.with(e.withKind(e.kind(),0)));
                    case MALFORMED -> out.add(p.with(e.withKind(BAD_AUDIO,e.generation())));
                    default -> throw new IllegalStateException("未定义的变换");
                }
            }
            require(last<0,"合包和调换需要偶数个匹配包");
        }
        require(out.size()<=Scenes.MAX_EVENTS,"变体展开后超过 4096 个事件");
        // 先显式赋予本轮生成顺序，避免同帧依赖排序实现或接收线程的唤醒顺序。
        for(int i=0;i<out.size();i++)out.set(i,out.get(i).with(out.get(i).event.numbered(i+1)));
        out.sort(Comparator.comparing(Piece::event,BY_TIME));
        notes.add("第 "+f.order()+" 项命中 "+hits+" 次，事件 "+source.size()+" → "+out.size());
        return out;
    }
    private static Event slice(Event event,int from,int to){
        var parts=new ArrayList<Signal>();
        int start=0;
        for(var p:event.signal()){
            int left=Math.max(from,start),right=Math.min(to,start+p.samples());
            if(right>left)parts.add(new Signal(right-left,p.level(),p.hz(),p.offset()+left-start));
            start+=p.samples();
        }
        if(parts.isEmpty())parts.add(new Signal(0,0,0,0));
        return event.withSignal(parts);
    }
}
