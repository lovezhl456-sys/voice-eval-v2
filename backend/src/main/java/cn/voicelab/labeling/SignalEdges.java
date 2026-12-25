package cn.voicelab.labeling;

import java.util.Arrays;

// 在已有候选周边寻找成片的声音。考虑底噪和直流偏移，不能用此结果区分说话人或判断意图。
final class SignalEdges {
    private static final int FRAME=10,SAMPLES=16*FRAME;
    private final double[] level;
    private final int duration;
    SignalEdges(short[] pcm){
        duration=pcm.length/16;
        level=new double[pcm.length/SAMPLES];
        for(int k=0;k<level.length;k++){
            long sum=0,square=0;
            for(int i=k*SAMPLES;i<(k+1)*SAMPLES;i++){
                int x=pcm[i];sum+=x;square+=x*x;
            }
            level[k]=Math.sqrt(Math.max(0,(square-sum*sum/(double)SAMPLES)/SAMPLES));
        }
    }
    int start(int original,int previous,int end){
        int left=Math.max(original-480,previous<0?0:(previous+original)/2);
        int result=find(true,left,Math.min(original+420,end),original);
        return result+40<=end?result:original;
    }
    int end(int original,int start,int next){
        int right=Math.min(original+400,next<0?duration:(next+original)/2);
        int result=find(false,Math.max(original-440,start),right,original);
        return result>=start+40?result:original;
    }
    record Sound(int start,int end){}
    // 长空白中独立出现的短声只用来定位复听。两侧避开已有片段，排除直流、瞬时点击和稳定提示音。
    Sound unmarked(int previous,int next){
        int limit=next<0?duration:next;
        if(previous<0||limit-previous<1800)return null;
        int left=(previous+FRAME-1)/FRAME+50,right=Math.min(level.length,limit/FRAME-(next<0?0:50));
        if(right-left<35)return null;
        double[] background=Arrays.copyOfRange(level,left,right);
        Arrays.sort(background);
        double threshold=Math.max(125,background[background.length/5]*3.2);
        int first=-1,last=-1,count=0;
        double peak=0,sum=0;
        for(int i=left;i<=right;i++){
            if(first>=0&&(i==right||i-last>22)){
                boolean separate=first-left>=35&&(next<0||right-last-1>=35);
                if(separate&&count>=12&&last-first<220&&peak>=Math.max(410,threshold*1.5)&&peak>1.45*sum/count)
                    return new Sound(first*FRAME-120,Math.min(limit,(last+1)*FRAME+120));
                first=-1;count=0;sum=0;peak=0;
            }
            if(i==right||level[i]<threshold)continue;
            // 单个脉冲不能给旁边的恒定音制造起点或异常峰值。
            int neighbours=0;
            for(int j=Math.max(left,i-2);j<Math.min(right,i+3);j++)if(level[j]>=threshold)neighbours++;
            if(neighbours<3)continue;
            if(first<0)first=i;
            last=i;count++;peak=Math.max(peak,level[i]);sum+=level[i];
        }
        return null;
    }
    private int find(boolean first,int from,int to,int original){
        int a=Math.max(0,(from+FRAME-1)/FRAME),b=Math.min(level.length,to/FRAME);
        if(b-a<8)return original;
        double[] sample=Arrays.copyOfRange(level,a,b);
        Arrays.sort(sample);
        // 局部底噪上浮约 8 dB。整窗底噪过高时保留已有分段，避免对持续背景声吸附。
        double floor=sample[sample.length/10];
        if(floor>470)return original;
        double threshold=Math.min(470,Math.max(84,floor*2.5));
        for(int i=first?a:b-1;i>=a&&i<b;i+=first?1:-1){
            if(level[i]<threshold)continue;
            int voices=0;
            for(int j=Math.max(a,i-2);j<Math.min(b,i+4);j++)if(level[j]>=threshold)voices++;
            if(voices<3)continue;
            int at=(first?i:i+1)*FRAME;
            // 只向外扩展可信的连续声音。收紧时避免把一个清辅音或短应声整个去掉。
            int add=first?original-at:at-original;
            if(add>350)return original;
            if(add< -150||Math.abs(add)<20)return original;
            return at;
        }
        return original;
    }
}
