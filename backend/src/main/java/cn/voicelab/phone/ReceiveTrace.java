package cn.voicelab.phone;

import java.util.Arrays;

/** 以单调媒体原点记录非空读包的实际次序。0 错源、1 格式不符、2 未落槽、3 解码成功。 */
public record ReceiveTrace(int[] boundary,long[] readStartUs,long[] readEndUs,long[] decodeStartUs,
                           long[] decodeEndUs,int[] sequence,int[] outcome,int omitted,
                           long maxReadNs,long maxDecodeNs) {
    /** 单写者，达到上限仍继续解码、计数和保留峰值，不在热路径扩容。 */
    static final class Buffer {
        private final int[] boundary,sequence,outcome;
        private final long[] readStart,readEnd,decodeStart,decodeEnd;
        private long maxRead,maxDecode;
        private int used,omitted;

        Buffer(int frames){
            int size=Math.min(24576,Math.max(256,14*frames));
            boundary=new int[size];sequence=new int[size];outcome=new int[size];
            readStart=new long[size];readEnd=new long[size];decodeStart=new long[size];decodeEnd=new long[size];
        }

        void record(int frame,long origin,long enter,long read,long start,long end,int seq,int result){
            maxRead=Math.max(maxRead,read-enter);
            if(result!=0)maxDecode=Math.max(maxDecode,end-start);
            if(used==boundary.length){omitted++;return;}
            int k=used++;
            boundary[k]=frame;sequence[k]=seq;outcome[k]=result;
            readStart[k]=(enter-origin)/1000;readEnd[k]=(read-origin)/1000;
            decodeStart[k]=result==0?-1:(start-origin)/1000;
            decodeEnd[k]=result==0?-1:(end-origin)/1000;
        }

        ReceiveTrace freeze(){
            return new ReceiveTrace(Arrays.copyOf(boundary,used),Arrays.copyOf(readStart,used),
                    Arrays.copyOf(readEnd,used),Arrays.copyOf(decodeStart,used),Arrays.copyOf(decodeEnd,used),
                    Arrays.copyOf(sequence,used),Arrays.copyOf(outcome,used),omitted,maxRead,maxDecode);
        }
    }
}
