package cn.voicelab.replay.model;

import cn.voicelab.common.Json;
import java.util.*;

/** 格式只表达可再生的合成信号。原始投递身份与管理端备注不进入场景文件。 */
public record Scene(int version, int generator, Protocol protocol, String rules, Stop stop, int frames,
                    int cueMs, long seed, List<Event> events, List<Fault> faults) {
    public enum Protocol { STREAM, FISH, QUEUE }
    public enum Stop { WINDOW, REPLY }
    // AFTER 表示上一帧已做完停止判断，但尚未将媒体时钟推进到下一帧。
    public enum Phase { BEFORE, IN_FLIGHT, AFTER }
    public enum Kind { TURN, START, AUDIO, DONE, CANCEL, REPLACE, CLEAR, DISCONNECT, BAD_AUDIO, NO_CLOSE, HANDSHAKE_FAIL }
    public enum Effect { SPLIT, MERGE, TRIM, SILENCE, EMPTY, DELAY, LATE, JITTER, BURST, PAUSE,
        DROP, DUPLICATE, SWAP, ANONYMOUS, INTERRUPT, CANCEL, REPLACE, CLEAR, MIX, DISCONNECT,
        MALFORMED, NO_CLOSE, HANDSHAKE_FAIL }
    public record Signal(int samples,int level,int hz,int offset) {
        public short at(int i,int rate){
            return hz==0?(short)level:(short)Math.round(level*StrictMath.sin((i+offset)*2*StrictMath.PI*hz/rate));
        }
    }
    public record Event(int order,int frame,Phase phase,Kind kind,int generation,int turn,
                        List<Signal> signal,boolean fragment,boolean alias) {
        public boolean packet(){return kind==Kind.AUDIO||kind==Kind.BAD_AUDIO;}
        public int samples(){int n=0;for(var s:signal)n+=s.samples();return n;}
        public Event numbered(int sequence){return new Event(sequence,frame,phase,kind,generation,turn,signal,fragment,alias);}
        public Event moved(int next,Phase stage){return new Event(order,next,stage,kind,generation,turn,signal,fragment,alias);}
        public Event withSignal(List<Signal> parts){return new Event(order,frame,phase,kind,generation,turn,List.copyOf(parts),fragment,alias);}
        public Event withKind(Kind type,int owner){return new Event(order,frame,phase,type,owner,turn,signal,fragment,alias);}
    }
    /** 包区间为原始清单中的音频序号（从 1 起），0 表示不限制。帧区间含两端。 */
    public record Fault(int order,Effect effect,int generation,int firstPacket,int lastPacket,
                        int fromFrame,int toFrame,Phase phase,int amount,int chance) {}
    public record Delivery(int sequence,int packet,Event event) {}
    public record Plan(List<Delivery> original,List<Delivery> actual,List<String> changes,
                       int maxFrames,int sourceSamples,String inputHash,String scheduleHash,List<String> loopRestrictions) {}
    public static final Comparator<Event> BY_TIME=Comparator.comparingInt(Event::frame)
            .thenComparing(Event::phase).thenComparingInt(Event::order);
    public int limit(){return stop==Stop.REPLY?frames+1000:frames;}
    public Scene recorded(List<Event> input){
        return new Scene(version,generator,protocol,rules,stop,frames,cueMs,seed,List.copyOf(input),List.of());
    }
    public String identity(){
        return Json.digest(List.of(version,generator,protocol,stop,frames,cueMs,seed,
                events.stream().sorted(BY_TIME).toList(),faults.stream().sorted(Comparator.comparingInt(Fault::order)).toList()));
    }
}
