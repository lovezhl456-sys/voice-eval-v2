package cn.voicelab.evaluation;

import cn.voicelab.audio.*;
import cn.voicelab.common.Json;
import cn.voicelab.library.Sample;
import java.util.Arrays;
import static cn.voicelab.common.Problem.require;

// 已存回放在复核前须与实际采集时长和冻结的原声选区一致。客户轨尾部通常是等待回答的静音。
public record RecordedTracks(short[] caller,short[] assistant,short[] clip) {
    public static RecordedTracks read(AudioStore audio,Sample.Spec spec,String caller,String assistant,int durationMs){
        var tracks=audio.verifiedPair(caller,assistant);
        short[] a=tracks.customer(),b=tracks.assistant();
        require(a.length==b.length && a.length==durationMs*16L,"通话时长与记录不符");
        require(spec.durationMs()>0 && a.length>=spec.durationMs()*16L && spec.clips().size()==1,
                "客户轨与冻结的用例选区不符");
        var clip=Arrays.copyOf(a,spec.durationMs()*16);
        require(Json.hash(Audio.wav(clip)).equals(spec.clips().getFirst()),"客户轨与冻结的用例选区不符");
        return new RecordedTracks(a,b,clip);
    }
    public void checkPadding(){
        for(int i=clip.length;i<caller.length;i++)
            require(caller[i]==0,"客户轨选区外还有声音，无法按单段核对");
    }
}
