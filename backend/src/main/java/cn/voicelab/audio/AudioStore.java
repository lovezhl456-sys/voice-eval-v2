package cn.voicelab.audio;

import cn.voicelab.common.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class AudioStore {
    private final JdbcTemplate db;
    public AudioStore(JdbcTemplate db) { this.db = db; }

    public String save(short[] pcm) {
        if (pcm.length == 0) return null;
        byte[] wav = Audio.wav(pcm);
        String id = Json.hash(wav);
        db.update("INSERT INTO vl_audio(id,wav,duration_ms) VALUES (?,?,?) ON DUPLICATE KEY UPDATE id=id",
                id,wav,pcm.length/16);
        return id;
    }

    public byte[] file(String id) {
        var files = db.query("SELECT wav FROM vl_audio WHERE id=?", (rs,n)->rs.getBytes(1), id);
        if (files.isEmpty()) throw new Problem(404,"录音不存在");
        return files.get(0);
    }

    public record Pair(short[] customer,short[] assistant){}
    // 两条音轨在同一次查询的读视图内核对；同一个摘要只取一份。逐项校验和音频格式要求不变。
    public Pair verifiedPair(String customer,String assistant){
        var tracks=new java.util.HashMap<String,short[]>();
        db.query("SELECT id,wav FROM vl_audio WHERE id IN (?,?)",rs->{
            String key=rs.getString(1);
            byte[] wav=rs.getBytes(2);
            Problem.require(Json.hash(wav).equals(key),"音轨完整性核对失败");
            tracks.put(key,Audio.annotationTrack(wav));
        },customer,assistant);
        if(!tracks.containsKey(customer)||!tracks.containsKey(assistant))throw new Problem(404,"录音不存在");
        return new Pair(tracks.get(customer),tracks.get(assistant));
    }
    public short[] clip(String id) { return Audio.decode(file(id),480); }
}
