package cn.voicelab.library;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

@Service
public class Library {
    private final JdbcTemplate db;
    private final AudioStore audio;
    public Library(JdbcTemplate db, AudioStore audio) { this.db = db; this.audio = audio; }

    @Transactional
    public Sample upload(String title, String mode, String expected, String instruction, int afterMs, List<byte[]> files,String expectations) {
        boolean single = mode.equals("SINGLE") || mode.equals("HOLD");
        require(single || Set.of("BARGE","MULTI","BACKCHANNEL").contains(mode),"未知录音方式");
        require(mode.equals("MULTI") ? files.size()>=2 && files.size()<=16 : files.size() == (single ? 1 : 2), single ? "请选择一段录音" : "多轮需 2–16 段，插话或附和需 2 段");
        require(afterMs >= 0 && afterMs <= 15000, "间隔须在 0–15000 毫秒之间");
        require(expected.length() <= 400 && instruction.length() <= 1000, "预期答案或指令过长");
        List<String> clips = new ArrayList<>();
        int duration = 0;
        for (var bytes : files) {
            short[] pcm = Audio.decode(bytes);
            require(Audio.level(pcm)>8,"录音中没有检测到有效声音");
            clips.add(audio.save(pcm));
            duration += pcm.length/16;
        }
        require(duration <= 120000,"每题输入总时长最多 120 秒");
        String rule="";
        if(expectations!=null&&!expectations.isBlank()){
            var values=expectations.lines().map(String::strip).toList();
            require(mode.equals("MULTI") && values.size()==files.size()
                    && values.stream().allMatch(s->s.length()<=400),"逐轮预期须与录音数量相同，每行最长 400 字");
            require(expected.isBlank(),"请在逐轮预期中填写末轮条件，不要重复填写");
            rule=Json.write(Map.of("expectations",values));
        }
        var spec = new Sample.Spec(clips,expected.strip(),instruction.strip(),single?0:afterMs,duration,"pcm",rule);
        return save("USER", Problem.label(title,160,"录音标题"),mode,spec,null,null);
    }

    public Sample save(String source,String title,String mode,Sample.Spec spec,Integer original,String originalFp) {
        String fp = originalFp == null ? Json.digest(List.of(source,mode,spec)) : originalFp;
        String id = UUID.randomUUID().toString();
        db.update("""
          INSERT INTO vl_sample(id,title,mode,fingerprint,spec,source,original_no)
          VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id
          """,id,title,mode,fp,Json.write(spec),source,original);
        var rows = samples("WHERE fingerprint=?", fp);
        require(!rows.isEmpty() && Objects.equals(original,rows.get(0).originalNo()),"题号冲突，请核对已导入的样本版本");
        return rows.get(0);
    }

    public Sample get(String id) {
        var rows = samples("WHERE id=?",id);
        if (rows.isEmpty()) throw new Problem(404,"找不到该录音");
        return rows.get(0);
    }

    /** 固定计划一次读取全部用例，再按提交顺序还原。不能依赖 IN 的返回顺序。 */
    public List<Sample> ordered(List<String> ids) {
        var marks=String.join(",",Collections.nCopies(ids.size(),"?"));
        var found=new HashMap<String,Sample>();
        for(var sample:samples("WHERE id IN ("+marks+")",ids.toArray()))found.put(sample.id(),sample);
        if(!found.keySet().containsAll(ids))throw new Problem(404,"部分录音已不可用，请重新核对题单");
        return ids.stream().map(found::get).toList();
    }

    public List<Sample> samples(String where,Object... args) {
        return db.query("SELECT * FROM vl_sample "+where,(r,n)->new Sample(r.getString("id"),
                r.getString("title"),r.getString("mode"),r.getString("fingerprint"),
                Json.read(r.getString("spec"),Sample.Spec.class),r.getString("source"),
                (Integer)r.getObject("original_no")),args);
    }

    public List<Sample> all(boolean bench) {
        return samples("WHERE source='USER' OR (? AND source='BENCH') ORDER BY original_no,created DESC,id",bench)
                .stream().map(ChineseBench::listed).toList();
    }

    public Sample incoming() {
        return save("LIVE","电话呼入","LIVE",new Sample.Spec(List.of(),"","",0,0,"pcmu",""),null,null);
    }

    public List<short[]> recordings(Sample sample) {
        return sample.spec().clips().stream().map(audio::clip).toList();
    }
}
