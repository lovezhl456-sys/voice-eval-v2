package cn.voicelab.phone;

import cn.voicelab.common.Problem;
import java.nio.*;
import java.util.*;
import static cn.voicelab.common.Problem.require;

// 只提取本次评测需要的 G.711 负载和相对时钟。网络地址、端口和信令都不写入报告。
final class Capture {
    record Packet(int seq,long timestamp,long micros,int pt,byte[] samples) {}
    record StreamKey(int from,int to,int ports,int ssrc,int type) {}
    static List<List<Packet>> read(byte[] bytes){
        require(bytes.length>=24 && bytes.length<=16*1024*1024,"仅支持不超过 16 MB 的 PCAP");
        ByteBuffer input=ByteBuffer.wrap(bytes);
        int magic=input.getInt();
        boolean nano=magic==0xa1b23c4d||magic==0x4d3cb2a1;
        require(nano||magic==0xa1b2c3d4||magic==0xd4c3b2a1,"请选择经典 PCAP 文件，PCAPNG 请先转为 PCAP");
        if(magic==0xd4c3b2a1||magic==0x4d3cb2a1)input.order(ByteOrder.LITTLE_ENDIAN);
        input.position(20);
        int type=input.getInt()&65535;
        require(Set.of(1,101,113,0,228).contains(type),"不支持的链路类型");
        var streams=new LinkedHashMap<StreamKey,List<Packet>>();
        int seen=0;
        while(input.hasRemaining()){
            require(input.remaining()>=16,"抓包头被截断");
            long time=Integer.toUnsignedLong(input.getInt())*1000000+Integer.toUnsignedLong(input.getInt())/(nano?1000:1);
            int n=input.getInt();input.getInt();
            require(n>=0&&n<=input.remaining()&&++seen<=100000,"抓包长度或包数异常");
            ByteBuffer p=input.slice(input.position(),n).order(ByteOrder.BIG_ENDIAN);
            input.position(input.position()+n);
            int ip=type==1?14:type==113?16:type==0?4:0;
            if(type==1&&n>=18&&(p.getShort(12)&65535)==0x8100)ip+=4;
            if(n<ip+20||(p.get(ip)&0xf0)!=0x40||p.get(ip+9)!=17||(p.getShort(ip+6)&0x3fff)!=0)continue;
            int udp=ip+4*(p.get(ip)&15),rtp=udp+8;
            if(udp<ip+20||rtp+12>n||(p.get(rtp)&0xc0)!=0x80)continue;
            int end=udp+Short.toUnsignedInt(p.getShort(udp+4));
            int pt=p.get(rtp+1)&127;
            if((pt!=0&&pt!=8)||end>n||end<rtp+12)continue;
            int a=rtp+12+(p.get(rtp)&15)*4;
            if((p.get(rtp)&16)!=0){
                if(a+4>end)continue;
                a+=4+4*Short.toUnsignedInt(p.getShort(a+2));
            }
            if((p.get(rtp)&32)!=0)end-=Byte.toUnsignedInt(p.get(end-1));
            if(end<=a||end-a>960)continue;
            var key=new StreamKey(p.getInt(ip+12),p.getInt(ip+16),p.getInt(udp),p.getInt(rtp+8),pt);
            byte[] samples=new byte[end-a];p.get(a,samples);
            streams.computeIfAbsent(key,k->new ArrayList<>()).add(new Packet(Short.toUnsignedInt(p.getShort(rtp+2)),
                    Integer.toUnsignedLong(p.getInt(rtp+4)),time,pt,samples));
            require(streams.size()<=128,"媒体流过多，请裁剪到单次通话");
        }
        var available=streams.values().stream().filter(s->s.size()>1).sorted((x,y)->Integer.compare(y.size(),x.size())).toList();
        require(!available.isEmpty(),"未找到连续的 PCMU 或 PCMA 音频包");return available;
    }
}
