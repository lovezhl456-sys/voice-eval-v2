package cn.voicelab.replay.store;

import cn.voicelab.common.Json;
import cn.voicelab.common.Problem;
import cn.voicelab.replay.engine.Trial;
import java.io.*;
import java.util.zip.*;
import static cn.voicelab.common.Problem.require;
import static java.nio.charset.StandardCharsets.UTF_8;

/** 只在通话归档后压缩。各原轨分列，列表和普通摘要不加载轨道或逐帧过程。 */
final class Tape {
    private Tape(){}
    static final int MAX_BYTES=12*1024*1024, STORED=3*1024*1024;
    static byte[] pack(Trial.Detail detail){
        byte[] input=Json.write(detail).getBytes(UTF_8);
        require(input.length<=MAX_BYTES,"过程数据超过 12 MiB");
        try{
            var bytes=new ByteArrayOutputStream();
            try(var zip=new GZIPOutputStream(bytes)){zip.write(input);}
            require(bytes.size()<=STORED,"压缩后过程超过 3 MiB");
            return bytes.toByteArray();
        }catch(IOException e){throw new Problem("无法压缩实验记录");}
    }
    static Trial.Detail unpack(byte[] data,String digest){
        require(data!=null&&data.length<=STORED&&Json.hash(data).equals(digest),"过程缺失或摘要不符，不能完整重放");
        try(var zip=new GZIPInputStream(new ByteArrayInputStream(data))){
            byte[] raw=zip.readNBytes(MAX_BYTES+1);
            require(raw.length<=MAX_BYTES,"记录超过读取上限");
            var detail=Json.read(new String(raw,UTF_8),Trial.Detail.class);
            require(detail.version()==1&&detail.summary().version()==1,"暂不支持此记录版本");
            return detail;
        }catch(IOException e){throw new Problem("过程记录不完整，请查看保留的录音");}
    }
}
