package cn.voicelab.lab.perturbation;

import java.util.*;
import static cn.voicelab.audio.Audio.*;
import static cn.voicelab.lab.perturbation.Probe.*;

/** 两种本地声学检测。统计各自变化，版本损失只使用双方原声都检出的帧。 */
final class Detection {
    private Detection(){}
    record Comparison(int frames,int common,Double lossA,Double lossB,Double delta,
                      int rescued,int regressed,Metrics a,Metrics b){}
    private record Flags(boolean energy,boolean periodic){}

    static Comparison compare(Disturbance.AudioPair pair){
        var a=new Changes();
        var b=new Changes();
        int common=0,missA=0,missB=0,rescued=0,regressed=0;
        // 不在末尾补造无声，尾部不足 20 ms 的片段可试听但不作为一个完整检测帧。
        int frames=pair.original().length/SAMPLES;
        for(int frame=0;frame<frames;frame++){
            int start=frame*SAMPLES;
            var clean=detect(pair.original(),start);
            var altered=detect(pair.changed(),start);
            a.observe(frame*FRAME_MS,clean.energy(),altered.energy());
            b.observe(frame*FRAME_MS,clean.periodic(),altered.periodic());
            if(!clean.energy()||!clean.periodic())continue;
            common++;
            if(!altered.energy())missA++;
            if(!altered.periodic())missB++;
            if(!altered.energy()&&altered.periodic())rescued++;
            if(altered.energy()&&!altered.periodic())regressed++;
        }
        boolean comparable=!pair.hits().isEmpty()&&common>0;
        return new Comparison(frames,common,comparable?100.0*missA/common:null,
                comparable?100.0*missB/common:null,comparable?100.0*(missB-missA)/common:null,
                rescued,regressed,a.finish(),b.finish());
    }

    private static Flags detect(short[] pcm,int start){
        long sum=0,power=0;
        for(int i=start;i<start+SAMPLES;i++){
            int x=pcm[i];
            sum+=x;
            power+=x*x;
        }
        boolean energy=power>=500L*500*SAMPLES;
        boolean periodic=power>=100L*100*SAMPLES&&periodic(pcm,start,sum/(double)SAMPLES);
        return new Flags(energy,periodic);
    }

    // 去直流后比较相隔 2–10 ms 的重叠序列，用各自能量归一化。全静音和常量没有周期证据。
    private static boolean periodic(short[] pcm,int start,double mean){
        for(int lag=RATE*2/1000;lag<=RATE*10/1000;lag++){
            double left=0,right=0,product=0;
            for(int i=start;i<start+SAMPLES-lag;i++){
                double x=pcm[i]-mean,y=pcm[i+lag]-mean;
                left+=x*x;
                right+=y*y;
                product+=x*y;
            }
            if(left>0&&right>0&&product>=0.60*StrictMath.sqrt(left*right))return true;
        }
        return false;
    }

    // 失检后，原本就没检出的静音不能充当恢复。下一帧原声与受扰都检出才结束本段。
    private static final class Changes {
        int clean,altered,lost,gained,episodes,recovered;
        boolean missing;
        final List<Change> changes=new ArrayList<>();

        void observe(int at,boolean original,boolean changed){
            if(original)clean++;
            if(changed)altered++;
            if(original&&!changed){
                if(!missing)episodes++;
                missing=true;
                lost++;
                changes.add(new Change(at,"LOST"));
            }else if(!original&&changed){
                gained++;
                changes.add(new Change(at,"GAINED"));
            }else if(original&&missing){
                recovered++;
                missing=false;
                changes.add(new Change(at,"RECOVERED"));
            }
        }

        Metrics finish(){return new Metrics(clean,altered,lost,gained,episodes,recovered,List.copyOf(changes));}
    }
}
