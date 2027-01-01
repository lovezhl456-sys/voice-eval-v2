package cn.voicelab.jobs.probe.media;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Json;
import cn.voicelab.evaluation.fixed.FixedPlayback.*;
import cn.voicelab.library.probe.ProbeFlows.Version;
import cn.voicelab.systems.probe.OutboundRoute;
import java.io.*;
import java.util.List;

/** 一次性、定型的本地管道。长度、类型都有界，PCM 按小端原样传递。 */
final class MediaPipe {
    static final int READY=1,ALLOW=2,STOP=3,UPDATE=4,FINAL=5,ERROR=6;
    static final int MAX_PCM=9000*640;
    record Job(long parent,OutboundRoute route,Version version) {}
    record Update(Progress progress,List<Signal> events) {}
    record Summary(String result,String delivery,String observation,String notice,long endedMs,Report report) {}
    private MediaPipe(){}

    static void packet(DataOutputStream out,byte[] bytes)throws IOException{
        out.writeInt(bytes.length);
        out.write(bytes);
    }
    static byte[] packet(DataInputStream in,int max)throws IOException{
        int size=in.readInt();
        if(size<0||size>max)throw new IOException("媒体管道长度异常");
        var data=new byte[size];
        in.readFully(data);
        return data;
    }
    static void write(DataOutputStream out,Object record)throws IOException{
        packet(out,Json.MAPPER.writeValueAsBytes(record));
    }
    static <T> T read(DataInputStream in,Class<T> type)throws IOException{
        return Json.MAPPER.readValue(packet(in,12*1024*1024),type);
    }
    static void finish(DataOutputStream out,Result result)throws IOException{
        out.writeByte(FINAL);
        write(out,new Summary(result.result(),result.delivery(),result.observation(),result.notice(),
                result.endedMs(),result.report()));
        packet(out,Audio.raw(result.caller()));
        packet(out,Audio.raw(result.remote()));
        out.flush();
    }
    static Result result(DataInputStream in)throws IOException{
        var s=read(in,Summary.class);
        var caller=packet(in,MAX_PCM);
        var remote=packet(in,MAX_PCM);
        if(caller.length!=s.report().timing().sentUs().length*640||remote.length>caller.length||
                !Json.hash(caller).equals(s.report().timing().pcmHash()))throw new IOException("实发轨与回执不符");
        return new Result(s.result(),s.delivery(),s.observation(),s.notice(),s.endedMs(),
                s.report(),Audio.unpack(caller),Audio.unpack(remote));
    }
}
