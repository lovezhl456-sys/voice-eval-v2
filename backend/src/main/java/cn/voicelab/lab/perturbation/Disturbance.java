package cn.voicelab.lab.perturbation;

import cn.voicelab.audio.Audio;
import cn.voicelab.phone.G711;
import java.util.*;
import static cn.voicelab.lab.perturbation.Probe.Input;

/** 单一干扰。抽签与噪声各用一条固定伪随机序列，保证不同干扰使用相同的抽签。 */
final class Disturbance {
    private Disturbance(){}
    record AudioPair(short[] original,short[] changed,int selected,List<Integer> hits){}

    static AudioPair apply(short[] original,Input input){
        short[] changed=original.clone();
        Random draw=new Random(input.seed());
        Random noise=new Random(input.seed()^0x6d736720L);
        int selected=0;
        List<Integer> hits=new ArrayList<>();
        // 只改变可在两路检测中完整计量的帧，原样保留尾部。
        for(int start=0;start+Audio.SAMPLES<=original.length;start+=Audio.SAMPLES){
            if(draw.nextInt(100)>=input.rate())continue;
            selected++;
            int end=start+Audio.SAMPLES;
            switch(input.kind()){
                case DROP -> Arrays.fill(changed,start,end,(short)0);
                case NOISE -> addNoise(changed,start,end,noise,input.level());
                case MULAW -> {
                    short[] frame=Arrays.copyOfRange(original,start,end);
                    short[] decoded=G711.pcmuRoundTrip(frame);
                    System.arraycopy(decoded,0,changed,start,decoded.length);
                }
            }
            if(!Arrays.equals(original,start,end,changed,start,end))hits.add(start*1000/Audio.RATE);
        }
        return new AudioPair(original,changed,selected,List.copyOf(hits));
    }

    private static void addNoise(short[] pcm,int from,int to,Random random,int level){
        for(int i=from;i<to;i++){
            int sample=pcm[i]+random.nextInt(2*level+1)-level;
            pcm[i]=(short)Math.max(Short.MIN_VALUE,Math.min(Short.MAX_VALUE,sample));
        }
    }
}
