package cn.voicelab.library.probe;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.library.probe.FrameTable.*;
import static cn.voicelab.common.Problem.require;

@Service
public class ProbeFlows {
    private final JdbcTemplate db;
    private final ProbeClips clips;
    public ProbeFlows(JdbcTemplate db,ProbeClips clips){this.db=db;this.clips=clips;}
    public record Version(String id,int revision,Manifest manifest) {}
    public record Summary(String id,int revision,String title,int frames,String pcmHash,String observation,boolean current) {}
    public record Preview(Manifest manifest,String digest) {}
    public record Publish(Draft draft,String digest,boolean listened) {}
    public record Saved(String id,int revision,Draft draft) {}
    public record Loaded(Version version,short[] pcm) {}

    public Preview preview(Draft draft){
        var result=compile(draft,clips::read);
        return new Preview(result.manifest(),Json.digest(result.manifest()));
    }
    public byte[] listen(Draft draft){
        return Audio.wav(Audio.unpack(compile(draft,clips::read).pcm()));
    }
    @Transactional public Version publish(Publish input){
        var draft=input.draft();
        var compiled=compile(draft,clips::read);
        require(input.listened()&&Json.digest(compiled.manifest()).equals(input.digest()),"请试听并确认当前主叫音轨和完整时间表");
        boolean first=draft.flowId()==null||draft.flowId().isBlank();
        String id=first?UUID.randomUUID().toString():draft.flowId();
        require(first?draft.baseRevision()==0:draft.baseRevision()>0,"请核对流程基线");
        if(first)db.update("INSERT INTO vl_probe_flow(id,revision) VALUES(?,1)",id);
        else if(db.update("UPDATE vl_probe_flow SET revision=revision+1 WHERE id=? AND revision=?",id,draft.baseRevision())!=1)
            throw new Problem(409,"流程已有新版，本页修改已保留。请对照当前版本或另存副本");
        int revision=draft.baseRevision()+1;
        db.update("INSERT INTO vl_probe_version(id,revision,manifest,pcm) VALUES(?,?,?,?)",
                id,revision,Json.write(compiled.manifest()),compiled.pcm());
        return new Version(id,revision,compiled.manifest());
    }
    public List<Summary> list(){
        return db.query("""
            SELECT v.id,v.revision,v.manifest,f.revision FROM vl_probe_version v JOIN vl_probe_flow f ON v.id=f.id
            ORDER BY v.created DESC,v.id,v.revision DESC
            """,(r,n)->{
                Manifest m=Json.read(r.getString(3),Manifest.class);
                return new Summary(r.getString(1),r.getInt(2),m.draft().title(),m.frames(),m.pcmHash(),
                        m.draft().observation(),r.getInt(2)==r.getInt(4));
            });
    }
    public Version get(String id,int rev){
        var rows=db.query("SELECT manifest FROM vl_probe_version WHERE id=? AND revision=?",
                (r,n)->new Version(id,rev,Json.read(r.getString(1),Manifest.class)),id,rev);
        if(rows.isEmpty())throw new Problem(404,"锁定版本不存在");
        return rows.getFirst();
    }
    public Loaded load(String id,int rev){
        var v=get(id,rev);
        byte[] pcm=db.queryForObject("SELECT pcm FROM vl_probe_version WHERE id=? AND revision=?",byte[].class,id,rev);
        require(pcm!=null&&pcm.length==640*v.manifest().frames()&&Json.hash(pcm).equals(v.manifest().pcmHash()),"锁定主叫音轨不完整，已阻止拨号");
        return new Loaded(v,Audio.unpack(pcm));
    }
    @Transactional public Saved save(Saved s){
        require(s.draft()!=null&&s.draft().steps()!=null&&s.draft().steps().size()<=32&&Json.write(s.draft()).length()<=32000,"草稿内容过长");
        boolean create=s.id()==null||s.id().isBlank();
        String id=create?UUID.randomUUID().toString():s.id();
        if(create)db.update("INSERT INTO vl_probe_draft(id,revision,draft) VALUES(?,1,?)",id,Json.write(s.draft()));
        else if(db.update("""
            UPDATE vl_probe_draft SET revision=revision+1,modified=NOW(3),draft=? WHERE id=? AND revision=?
            """,Json.write(s.draft()),id,s.revision())!=1)throw new Problem(409,"草稿已更新，请核对最新版或另存副本");
        return new Saved(id,create?1:s.revision()+1,s.draft());
    }
    public List<Saved> drafts(){
        return db.query("SELECT id,revision,draft FROM vl_probe_draft ORDER BY modified DESC,id",
                (r,n)->new Saved(r.getString(1),r.getInt(2),Json.read(r.getString(3),Draft.class)));
    }
}
