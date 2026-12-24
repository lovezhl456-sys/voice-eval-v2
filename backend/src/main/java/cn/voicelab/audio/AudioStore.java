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

    public short[] clip(String id) { return Audio.decode(file(id),480); }
}
