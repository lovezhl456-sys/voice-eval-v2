package cn.voicelab.phone;

// 只解释原接收器已经做出的取舍，不重排、不补播。每侧固定 256 个槽，越界样本不猜新旧。
// 使用展开后的序号作标记，区分回绕后的新包与同槽的历史包。
final class SequenceWindow {
    private static final int WINDOW=256;
    private final long[] seen=new long[WINDOW];
    private long highest=-1,first;
    int gaps,recovered,reordered,late,duplicates,wraps,unclassified;

    void advanced(int seq,int distance){
        if(highest<0){
            first=highest=seq;
        }else{
            if(seq<(highest&0xffff))wraps++;
            highest+=distance;
            gaps+=distance-1;
        }
        mark(highest);
    }

    void discarded(int distance){
        int behind=(-distance)&0xffff;
        long index=highest-behind;
        if(behind>=WINDOW||index<first){
            unclassified++;
            return;
        }
        if(seen[slot(index)]==index+1){
            duplicates++;
            return;
        }
        // 已见前后两个包之间的缺口，后续回补仍由原接收器丢弃。
        mark(index);
        recovered++;
        if(behind>=3)late++;
        else reordered++;
    }
    private static int slot(long index){return (int)index&(WINDOW-1);}
    private void mark(long index){seen[slot(index)]=index+1;}
}
