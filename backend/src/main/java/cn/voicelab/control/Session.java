package cn.voicelab.control;

// 每次以 16 kHz、20 ms 的单声道 PCM 交换声音。媒体时钟与供应商请求分开。
public interface Session extends AutoCloseable {
    short[] tick(short[] input);
    default void directive(String next) {}
    default void endOfInput() {}
    boolean busy();
    @Override void close();
}
