package cn.voicelab.phone;

import cn.voicelab.audio.VoiceActivity;
import cn.voicelab.audio.Audio;
import cn.voicelab.control.TraceLog.*;
import java.util.ArrayList;
import java.util.List;
import java.util.function.LongSupplier;
import java.util.function.ToIntFunction;

// 每侧由本侧媒体线程独占。只保留时间与计数，不保留地址、标识符、报文和录音。
final class PhoneObservation {
    private final String side;
    private final LongSupplier nanos;
    private final long origin;
    private final ToIntFunction<short[]> level;
    final SequenceWindow sequence=new SequenceWindow();
    private String codec;
    private int mediaNow=-1,firstPacket=-1,lastPacket=-1,firstDecoded=-1,firstVoice=-1;
    private int sent,received,decoded,invalid,afterBye;
    private int invite=-1,connected=-1,bye=-1,byeAck=-1,byeFrame=-1;
    private boolean observedTail;

    PhoneObservation(String side){this(side,System::nanoTime);}
    PhoneObservation(String side,LongSupplier nanos){this(side,nanos,Audio::level);}
    PhoneObservation(String side,LongSupplier nanos,ToIntFunction<short[]> level){
        this.level=level;
        this.side=side;
        this.nanos=nanos;
        origin=nanos.getAsLong();
    }
    private int elapsed(){return (int)((nanos.getAsLong()-origin)/1_000_000L);}
    void invite(){if(invite<0)invite=elapsed();}
    void connected(){if(connected<0)connected=elapsed();}
    void codec(int pt){codec=pt==8?"PCMA":"PCMU";}
    void frame(int ms){mediaNow=ms;}
    void bye(){
        if(bye>=0)return;
        bye=elapsed();
        byeFrame=mediaNow;
    }
    void byeAck(){if(bye>=0&&byeAck<0)byeAck=elapsed();}
    void sent(){sent++;}
    void packet(){
        received++;
        if(firstPacket<0)firstPacket=mediaNow;
        lastPacket=mediaNow;
        if(bye>=0){observedTail=true;afterBye++;}
    }
    void invalid(){invalid++;}
    void decoded(short[] pcm){
        decoded++;
        if(firstDecoded<0)firstDecoded=mediaNow;
        if(firstVoice<0&&VoiceActivity.voicedLevel(level.applyAsInt(pcm)))firstVoice=mediaNow;
    }
    // 只有已覆盖 BYE 之后的输入才能断言零个尾包。真实连接保持原收尾行为，不额外读包。
    void tailObserved(){if(bye>=0)observedTail=true;}

    PhoneLeg snapshot(){
        var signal=new SignalTimes(time(invite),time(connected),time(bye),time(byeAck));
        var media=new MediaTimes(time(firstPacket),time(firstDecoded),time(firstVoice),time(lastPacket),time(byeFrame));
        var counts=new PacketCounts(sent,received,decoded,invalid,sequence.gaps,sequence.recovered,
                sequence.reordered,sequence.late,sequence.duplicates,sequence.wraps,sequence.unclassified,
                observedTail?afterBye:null);
        return new PhoneLeg(side,codec,signal,media,counts,flags());
    }
    private static Integer time(int value){return value<0?null:value;}
    private List<String> flags(){
        var flags=new ArrayList<String>();
        if(connected<0)flags.add("NOT_CONNECTED");
        else if(received==0)flags.add("NO_RTP");
        else if(decoded==0)flags.add("UNDECODABLE");
        else if(firstVoice<0)flags.add("SILENT");
        if(invalid>0)flags.add("INVALID_PACKET");
        if(sequence.gaps>0)flags.add("GAPS");
        if(sequence.unclassified>0)flags.add("UNCLASSIFIED");
        if(connected>=0&&bye<0)flags.add("NO_BYE");
        if(bye>=0&&byeAck<0)flags.add("NO_BYE_ACK");
        if(bye>=0&&!observedTail)flags.add("POST_BYE_UNKNOWN");
        if(afterBye>0)flags.add("AFTER_BYE");
        return List.copyOf(flags);
    }
}
