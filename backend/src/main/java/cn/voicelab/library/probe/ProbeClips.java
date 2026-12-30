package cn.voicelab.library.probe;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import cn.voicelab.library.Library;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import static cn.voicelab.common.Problem.require;

@Repository
public class ProbeClips {
    private final JdbcTemplate db;
    private final AudioStore audio;
    private final Library library;
    public ProbeClips(JdbcTemplate db,AudioStore audio,Library library){
        this.db=db;this.audio=audio;this.library=library;
    }
    public record Clip(String id,String title,String text,String source,String originalHash,String pcmHash,
                       int samples,int frames,int padding,String conversion) {}
    public record Material(Clip clip,short[] samples) {}
    public record Import(String sampleId,int index,String text,boolean rights) {}

    public List<Clip> list(){
        return db.query("SELECT metadata FROM vl_probe_clip ORDER BY created DESC,id",
            (r,n)->Json.read(r.getString(1),Clip.class));
    }
    public Clip fromSample(Import input){
        require(input.rights(),"请确认录音可用于测试和留档");
        var s=library.get(input.sampleId());
        require("USER".equals(s.source())&&(s.spec().rule()==null||!s.spec().rule().contains("\"labelEvent\"")),
                "只允许复用自行上传的普通用例录音，标注、报告及受限题库不能直接转用");
        require(Boolean.FALSE.equals(db.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM vl_family_member f JOIN vl_holdout h ON h.family=f.family
                 WHERE f.sample_id=? AND (h.split_name='HOLDOUT' OR h.used_job IS NOT NULL))
                """,Boolean.class,s.id())),"留出组录音不能转用为拨测素材");
        require(input.index()>=0&&input.index()<s.spec().clips().size(),"用例段号不存在");
        String key=s.spec().clips().get(input.index());
        byte[] original=audio.file(key);
        require(Json.hash(original).equals(key),"用例录音摘要变化");
        return add(s.title()+" · "+(input.index()+1),input.text(),"用例 "+s.id()+" / "+(input.index()+1),original);
    }
    public Clip add(String title,String text,String source,byte[] original){
        require(original!=null&&original.length<=16*1024*1024,"单段 WAV 不超过 16 MB");
        short[] samples=Audio.decode(original);
        require(Audio.level(samples)>8,"未检测到有效声音，请用停顿表示静默");
        byte[] pcm=Audio.raw(samples);
        int frames=(samples.length+319)/320;
        var clip=new Clip(UUID.randomUUID().toString(),Problem.label(title,180,"素材名称"),
                text==null||text.isBlank()?"":Problem.label(text,500,"对应文案"),
                source,Json.hash(original),Json.hash(pcm),samples.length,frames,frames*320-samples.length,"mono-pcm16-16k-v1");
        db.update("INSERT INTO vl_probe_clip(id,metadata,original,pcm) VALUES(?,?,?,?)",clip.id(),Json.write(clip),original,pcm);
        return clip;
    }
    public Material read(String id){
        var rows=db.query("SELECT metadata,pcm FROM vl_probe_clip WHERE id=?",(r,n)->{
            var clip=Json.read(r.getString(1),Clip.class);
            byte[] pcm=r.getBytes(2);
            require(clip.id().equals(id)&&clip.pcmHash().equals(Json.hash(pcm))&&pcm.length==clip.samples()*2,"素材完整性核对失败");
            return new Material(clip,Audio.unpack(pcm));
        },id);
        if(rows.isEmpty())throw new Problem(404,"未找到对应素材，请重新选择录音");
        return rows.getFirst();
    }
}
