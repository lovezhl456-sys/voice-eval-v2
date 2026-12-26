package cn.voicelab.lab.perturbation;

import cn.voicelab.audio.Audio;
import java.util.List;
import static cn.voicelab.lab.perturbation.Probe.Source;

/** 合成声学探针。多段谐波、静音与衰减脉冲，不含人声、现成音频或参考答案。 */
final class Examples {
    private Examples(){}
    static final List<Source> SOURCES=List.of(
            new Source("demo-vowels","合成 · 断续元音",3600,true),
            new Source("demo-soft","合成 · 弱声与渐强",3200,true),
            new Source("demo-pulses","合成 · 间歇脉冲",3000,true));
    private static final int PER_MS=Audio.RATE/1000;

    static short[] generate(Source source){
        short[] pcm=new short[source.durationMs()*PER_MS];
        switch(source.id()){
            case "demo-vowels" -> {
                tone(pcm,240,920,146,3800,3800);
                tone(pcm,1440,2240,195,1900,1900);
                tone(pcm,2640,3350,125,3300,1700);
            }
            case "demo-soft" -> {
                tone(pcm,140,1260,181,200,1800);
                tone(pcm,1580,2400,167,1150,420);
                tone(pcm,2600,3000,137,3400,500);
            }
            case "demo-pulses" -> {
                for(int i=0;i<10;i++)tone(pcm,100+i*280,200+i*280,220,4300,400);
            }
            default -> throw new IllegalArgumentException("未知合成音例");
        }
        return pcm;
    }

    private static void tone(short[] pcm,int start,int end,int hz,int low,int high){
        int duration=(end-start)*PER_MS;
        for(int i=0;i<duration;i++){
            double envelope=Math.min(1,Math.min(i,duration-1-i)/(double)(10*PER_MS));
            double amplitude=low+(high-low)*i/(double)duration;
            double phase=2*StrictMath.PI*hz*i/Audio.RATE;
            double wave=StrictMath.sin(phase)+0.32*StrictMath.sin(phase*2)+0.15*StrictMath.sin(phase*4);
            pcm[start*PER_MS+i]=(short)Math.round(amplitude*envelope*wave);
        }
    }
}
