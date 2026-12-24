package cn.voicelab.audio;

import cn.voicelab.common.Problem;
import java.io.ByteArrayOutputStream;
import java.nio.*;
import java.util.Arrays;
import static cn.voicelab.common.Problem.require;

public final class Audio {
    public static final int RATE = 16000, SAMPLES = 320, FRAME_MS = 20, MAX_SEC = 120;
    private Audio() {}

    public static short[] decode(byte[] file) {return decode(file,MAX_SEC);}

    public static short[] annotationTrack(byte[] file){return decode(file,1500);}
    public static short[] labelInput(byte[] file){
        require(file!=null&&file.length>0,"请选择主音轨");
        return decode(file,480,true);
    }
    static short[] decode(byte[] file,int maxSeconds) {return decode(file,maxSeconds,false);}
    private static short[] decode(byte[] file,int maxSeconds,boolean requireMono) {
        require(file.length >= 44 && file.length <= (maxSeconds>480?48:16) * 1024 * 1024, "WAV 录音为空、过短或超过 16 MB");
        ByteBuffer b = ByteBuffer.wrap(file).order(ByteOrder.LITTLE_ENDIAN);
        require(b.getInt() == 0x46464952 && b.getInt() == file.length - 8 && b.getInt() == 0x45564157,
                "请选择完整的 RIFF WAV 录音");
        int channels = 0, rate = 0;
        while (b.remaining() >= 8) {
            int chunk = b.getInt(), length = b.getInt();
            require(length >= 0 && length <= b.remaining(), "WAV 数据段被截断");
            int next = b.position() + length;
            if (chunk == 0x20746d66) {
                require(length >= 16 && b.getShort() == 1, "仅支持 PCM 16 位 WAV 录音");
                channels = b.getShort();
                require(!requireMono || channels==1,"请先按客户和对侧拆成独立单声道，不要将两个声道混在一起");
                rate = b.getInt();
                b.getInt();
                require((channels == 1 || channels == 2) && rate >= 8000 && rate <= 48000
                        && b.getShort() == channels * 2 && b.getShort() == 16, "请选择 8–48 kHz 的单声道或双声道 PCM 16 位 WAV");
            } else if (chunk == 0x61746164) {
                require(channels != 0 && length % (channels * 2) == 0, "音频头或采样不完整");
                int samples = length / (channels * 2);
                require(samples >= rate / 50 && samples <= rate * maxSeconds, "单段录音须为 20 毫秒至 "+maxSeconds+" 秒");
                short[] pcm = new short[samples];
                for (int i = 0; i < samples; i++)
                    pcm[i] = channels == 1 ? b.getShort() : (short)((b.getShort() + b.getShort()) / 2);
                return convert(pcm, rate, RATE);
            }
            require(next + (length & 1) <= file.length, "WAV 段对齐错误");
            b.position(next + (length & 1));
        }
        throw new Problem("WAV 缺少声音数据");
    }

    public static short[] convert(short[] pcm, int from, int to) {
        if (from == to) return pcm;
        short[] out = new short[(int)((long)pcm.length * to / from)];
        for (int i = 0; i < out.length; i++) {
            double p = (double)i * from / to;
            int k = (int)p;
            double f = p - k;
            out[i] = (short)Math.round(pcm[k] * (1 - f) + pcm[Math.min(k+1, pcm.length-1)] * f);
        }
        return out;
    }

    public static byte[] raw(short[] pcm) {
        ByteBuffer b = ByteBuffer.allocate(pcm.length * 2).order(ByteOrder.LITTLE_ENDIAN);
        b.asShortBuffer().put(pcm);
        return b.array();
    }

    public static short[] unpack(byte[] raw) {
        require(raw.length % 2 == 0, "PCM 采样不完整");
        short[] pcm = new short[raw.length/2];
        ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer().get(pcm);
        return pcm;
    }

    public static byte[] wav(short[] pcm) {
        int size = pcm.length * 2;
        ByteBuffer h = ByteBuffer.allocate(44+size).order(ByteOrder.LITTLE_ENDIAN);
        h.putInt(0x46464952).putInt(36+size).putInt(0x45564157).putInt(0x20746d66).putInt(16);
        h.putShort((short)1).putShort((short)1).putInt(RATE).putInt(RATE * 2).putShort((short)2)
                .putShort((short)16).putInt(0x61746164).putInt(size).asShortBuffer().put(pcm);
        return h.array();
    }

    public static short[] frame(short[] x, int pos) {
        if (pos < 0 || pos >= x.length) return new short[SAMPLES];
        return Arrays.copyOfRange(x,pos,pos+SAMPLES);
    }

    public static int level(short[] x) {
        if (x.length == 0) return 0;
        long v = 0;
        for (short a : x) v += a * a;
        return (int)Math.sqrt((double)v/x.length);
    }

    public static short[] tone(int hz, boolean up) {
        short[] x = new short[5760];
        for (int n = 0; n < 2; n++) {
            double freq = ((n == 0) == up) ? hz : hz * 1.5;
            for (int i=0; i<2400; i++) x[n*2880+i] = (short)(6200 * Math.min(1,Math.min(i,2399-i)/130.0)
                    * Math.sin(2*Math.PI*freq*i/RATE));
        }
        return x;
    }

    public static class Track {
        private final ByteArrayOutputStream out = new ByteArrayOutputStream();
        public void append(short[] frame) { out.writeBytes(raw(frame)); }
        public short[] samples() { return unpack(out.toByteArray()); }
        public int millis() { return out.size()/32; }
        public void reset() { out.reset(); }
    }

    public static short[] mix(short[] a, short[] b) {
        short[] mix = new short[Math.max(a.length,b.length)];
        for (int i=0; i<mix.length; i++) {
            int v = (i<a.length?a[i]:0) + (i<b.length?b[i]:0);
            mix[i]=(short)Math.max(Short.MIN_VALUE, Math.min(Short.MAX_VALUE,v));
        }
        return mix;
    }
}
