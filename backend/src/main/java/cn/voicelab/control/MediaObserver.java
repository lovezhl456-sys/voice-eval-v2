package cn.voicelab.control;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * 受控合成实验的旁路。除上行入队和发送完成外，回调都在本通的同一临界区内。
 * 不允许写文件、访问数据库、启动网络请求或保留报文。普通通话没有观察器。
 */
public interface MediaObserver {
    void begin(int mediaMs);
    void message(JsonNode packet,int fragments,boolean accepted);
    void portion(int generation,int samples);
    void taken(short[] frame);
    void committed(int samples);
    void queued();
    void sent();
}
