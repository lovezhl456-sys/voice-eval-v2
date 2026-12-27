package cn.voicelab.answers;

// 每 20 毫秒去直流后看有效值。100 毫秒内至少三帧，避免把脉冲、底噪或仅有文字当作实播语音。
// 这是能量证据，持续的噪声和音乐也可能触发，不能据此推断词义或听清度。
public record Signal(String state,int peak,Integer firstMs,Integer lastMs,int activeMs,Integer tailMs,
                     Integer gapAtMs,Integer maxGapMs,Integer firstSecondActiveMs) {
    static final int FRAME=320;
    public static Signal of(short[] pcm){
        int frames=(pcm.length+FRAME-1)/FRAME;
        boolean[] voice=new boolean[frames];
        int peak=0;
        for(int i=0;i<frames;i++){
            int from=i*FRAME, to=Math.min(from+FRAME,pcm.length), size=to-from;
            long power=0,sum=0;
            for(int j=from;j<to;j++){
                int x=pcm[j];
                sum+=x;power+=(long)x*x;
                peak=Math.max(peak,Math.abs(x));
            }
            voice[i]=size>=160 && power*size-sum*sum>=10000L*size*size;
        }
        int first=-1,end=0,total=0,active=0,maxGap=0,firstSecond=0;
        Integer gapAt=null;
        for(int i=0;i<frames;i++){
            if(voice[i])active++;
            if(i>=5&&voice[i-5])active--;
            if(active<3)continue;
            for(int j=Math.max(end,i-4);j<=i;j++){
                if(!voice[j])continue;
                if(first<0)first=j;
                else if(j-end>maxGap){
                    gapAt=end*20;
                    maxGap=j-end;
                }
                end=j+1;
                int samples=Math.min(FRAME,pcm.length-j*FRAME);
                total+=samples;
                if(j-first<50)firstSecond+=samples;
            }
        }
        if(first<0)return new Signal(peak==0?"SILENT":"TRACE",peak,null,null,0,null,null,null,null);
        int last=Math.min(pcm.length/16,end*20);
        return new Signal("SOUND",peak,first*20,last,total/16,pcm.length/16-last,gapAt,maxGap*20,firstSecond/16);
    }
    boolean audible(){return firstMs!=null;}
    boolean cut(){return tailMs!=null&&tailMs<480;}
}
