package cn.voicelab.control;

import java.io.IOException;

/** 时钟只负责推进到媒体帧，不负责打分、收发或取队列。 */
public interface MediaClock extends AutoCloseable {
    void tick(int ms) throws IOException;
    int lag();
    @Override default void close() throws IOException {}
}
