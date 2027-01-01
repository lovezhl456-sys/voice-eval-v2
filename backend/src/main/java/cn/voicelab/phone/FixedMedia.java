package cn.voicelab.phone;

import cn.voicelab.common.*;
import java.net.*;
import java.nio.*;
import java.nio.channels.DatagramChannel;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.ThreadLocalRandom;

/** 一通最多 9000 帧。收包写入预分配槽，迟到包只能填入已知空槽，不能驱动主叫。 */
final class FixedMedia implements AutoCloseable {
    private final DatagramChannel channel;
    private final ByteBuffer out=ByteBuffer.allocateDirect(172),in=ByteBuffer.allocateDirect(2048);
    private final int pt,ssrc=ThreadLocalRandom.current().nextInt(),seq=ThreadLocalRandom.current().nextInt(65536),
            timestamp=ThreadLocalRandom.current().nextInt();
    private final byte[] encoded;
    private final FrameReceipts receipts;
    private volatile int written;
    private int prepared=-1;
    private volatile boolean finished;
    private long handedOff,beforeWrite;
    private final ReceiveTrace.Buffer trace;
    private InetSocketAddress remote;
    private int firstStamp,firstSeq,source,base,latest=-1;
    private final SequenceWindow sequence=new SequenceWindow();
    private final BitSet slots,waiting;
    private final short[] decoded;
    private int packets,invalid,untrusted,early,unplaced;
    private final long[] arrival;
    private int firstPacket=-1,firstDecoded=-1,firstVoice=-1,firstBoth=-1;
    private final short[] caller;
    private int count;

    FixedMedia(String bind,int port,int payload,short[] input) throws IOException {
        pt=payload;caller=input;trace=new ReceiveTrace.Buffer(input.length/320);
        encoded=new byte[input.length/2];
        receipts=new FrameReceipts(input.length/320);
        for(int i=0;i<encoded.length;i++)encoded[i]=G711.encode((short)((input[2*i]+input[2*i+1])/2),pt);
        decoded=new short[input.length];
        arrival=new long[input.length/320];
        slots=new BitSet(arrival.length);waiting=new BitSet(arrival.length);
        Arrays.fill(arrival,-1);
        channel=DatagramChannel.open(StandardProtocolFamily.INET);
        try{channel.bind(new InetSocketAddress(bind,port)).configureBlocking(false);}
        catch(IOException ex){channel.close();throw ex;}
    }
    int port(){return channel.socket().getLocalPort();}
    void connect(Sip.Media media){
        remote=new InetSocketAddress(media.address(),media.port());
    }
    void drainEarly()throws IOException{
        for(int i=0;i<64;i++){
            in.clear();
            if(channel.receive(in)==null)return;
            early++;
        }
    }
    // 前一个时间片准备下一包。没有交给传输层的包不会进入实发证据。
    void prepare(int index){
        if(index!=written||index<0||index>=arrival.length)throw new IllegalStateException("不能重发或跨过主叫帧");
        receipts.reserve(index,caller);
        prepared=index;
        out.clear().put((byte)128).put((byte)(pt|(index==0?128:0))).putShort((short)(seq+index))
                .putInt(timestamp+index*160).putInt(ssrc).put(encoded,index*160,160).flip();
    }
    boolean send(int index,long latestNanos)throws IOException{
        if(prepared!=index||index!=written)throw new IllegalStateException("主叫帧号与待发包不符");
        beforeWrite=System.nanoTime();
        if(beforeWrite-latestNanos>=0)return false;
        if(channel.send(out,remote)!=172)throw new Problem("RTP 发送失败");
        handedOff=System.nanoTime();
        // 只有整包成功交给本机 UDP 后才追加证据。收尾只读取已写槽位。
        receipts.retain(out);
        prepared=-1;
        written++;
        return true;
    }
    long pcmAt(){return receipts.pcmAt();}
    long wireAt(){return receipts.wireAt();}
    long handedOff(){return handedOff;}
    long beforeWrite(){return beforeWrite;}
    ReceiveTrace trace(){return trace.freeze();}
    FixedReceiver receiver()throws IOException{return new FixedReceiver(this,channel);}
    void endReception(){finished=true;}
    void receive(long origin)throws IOException{
        // 每批有界，读就绪会继续处理积压包。停止后不再把晚到包纳入听点。
        for(int n=0;n<64&&!finished;n++){
            in.clear();
            long enter=System.nanoTime();
            var from=channel.receive(in);
            long read=System.nanoTime();
            if(from==null||finished)break;
            int sent=written;
            if(!from.equals(remote)){
                untrusted++;
                trace.record(sent,origin,enter,read,0,0,-1,0);
                continue;
            }
            long us=(read-origin)/1000;
            if(firstPacket<0)firstPacket=(int)(us/1000);
            packets++;
            int before=count;
            int number=in.position()>=4?in.getShort(2)&65535:-1;
            long decode=System.nanoTime();
            boolean valid=accept(in.flip(),us,sent);
            long done=System.nanoTime();
            if(!valid)invalid++;
            trace.record(sent,origin,enter,read,decode,done,number,!valid?1:count==before?2:3);
        }
    }
    boolean accept(ByteBuffer b,long us,int sent){
        if(b.remaining()<12)return false;
        int flags=b.get()&255,type=b.get()&127,s=b.getShort()&65535,stamp=b.getInt(),id=b.getInt();
        int offset=12+(flags&15)*4;
        if(flags>>>6!=2||type!=pt||offset>b.limit()||(latest!=-1&&source!=id))return false;
        if((flags&16)!=0){
            if(offset+4>b.limit())return false;
            offset+=4+4*(b.getShort(offset+2)&65535);
        }
        int padding=(flags&32)==0?0:b.get(b.limit()-1)&255;
        if((flags&32)!=0&&padding==0||b.limit()-offset-padding!=160)return false;
        if(latest<0){
            firstStamp=stamp;firstSeq=s;source=id;
            base=Math.max(0,Math.min(sent-1,(int)(us/20000)));
            firstDecoded=(int)(us/1000);
        }
        int delta=stamp-firstStamp;
        if(delta%160!=0)return false;
        int slot=base+delta/160;
        int distance=latest==-1?1:(s-latest)&65535;
        if(distance>0&&distance<32768){
            sequence.advanced(s,distance);
            latest=s;
        }else{
            int recovered=sequence.recovered;
            sequence.discarded(distance);
            if(recovered==sequence.recovered)return true;
        }
        // 时间戳与首包的相对距离用于共同听点。远期或重复位置不能伪造已播放区间。
        if(slot<0||slot>=arrival.length||slot>sent+2||slots.get(slot)){unplaced++;return true;}
        b.position(offset);
        long power=0;
        for(int i=0;i<320;i+=2){
            short sample=G711.decode(b.get(),pt);
            decoded[slot*320+i]=decoded[slot*320+i+1]=sample;
            power+=2L*sample*sample;
        }
        slots.set(slot);count++;arrival[slot]=us;
        if(power>=320L*320*320){
            if(firstVoice<0)firstVoice=(int)(us/1000);
            waiting.set(slot);
        }
        return true;
    }
    FixedDial.Reception status(){
        // 对端可能先到。只对实发前缀做一次匹配，余下等下一批或封存，乱序保留最早槽。
        int committed=written;
        for(int i=waiting.nextSetBit(0);i>=0&&i<committed;i=waiting.nextSetBit(i+1)){
            if((firstBoth<0||i*20<firstBoth)&&receipts.voiced(i))firstBoth=i*20;
            waiting.clear(i);
        }
        return new FixedDial.Reception(packets,count,invalid,untrusted,early,unplaced,sequence.gaps,
                sequence.recovered,sequence.gaps-sequence.recovered,sequence.duplicates,
                nullable(firstPacket),nullable(firstDecoded),nullable(firstVoice),nullable(firstBoth));
    }
    private Integer nullable(int ms){return ms<0?null:ms;}
    FixedDial.Capture capture(){
        int length=Math.min(written,slots.length());
        return new FixedDial.Capture(status(),receipts.caller(written),
                Arrays.copyOf(decoded,length*320),Arrays.copyOf(arrival,written),
                Json.hash(receipts.payload(written)),ssrc,seq,timestamp,latest<0?null:firstSeq);
    }
    public void close(){try{channel.close();}catch(IOException ignored){}}
}
