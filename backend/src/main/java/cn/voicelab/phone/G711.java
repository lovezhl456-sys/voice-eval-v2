package cn.voicelab.phone;

public final class G711 {
    private G711() {}

    // 与电话发送端相同，两点平均成一个 8 kHz 样本，解码后复制回 16 kHz。
    public static short[] pcmuRoundTrip(short[] pcm16){
        short[] result=new short[pcm16.length];
        for(int i=0;i<pcm16.length;i+=2){
            int next=Math.min(i+1,pcm16.length-1);
            short sample=(short)((pcm16[i]+pcm16[next])/2);
            result[i]=result[next]=decode(encode(sample,0),0);
        }
        return result;
    }
    static byte encode(short value,int pt) {
        int x=value;
        if(pt==0) {
            int sign=x<0?128:0;
            int v=Math.min(32635,Math.abs(x))+132;
            int segment=24-Integer.numberOfLeadingZeros(v);
            return (byte)~(sign | (segment<<4) | ((v>>(segment+3))&15));
        }
        int mask=x>=0?0xd5:0x55;
        if(x<0)x=-x-1;
        if(x<256) return (byte)((x>>4)^mask);
        int segment=24-Integer.numberOfLeadingZeros(x);
        return (byte)(((segment<<4)|((x>>(segment+3))&15))^mask);
    }
    static short decode(byte value,int pt) {
        int v=(value^(pt==0?255:85))&255;
        int e=(v>>4)&7;
        int x=v&15;
        if(pt==0){
            int t=(((x<<3)+132)<<e)-132;
            return (short)((v&128)!=0?-t:t);
        }
        int t=(x<<4)+8;
        if(e!=0)t=(t+256)<<(e-1);
        return (short)((v&128)!=0?t:-t);
    }
}
