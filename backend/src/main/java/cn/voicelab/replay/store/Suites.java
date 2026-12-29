package cn.voicelab.replay.store;

import cn.voicelab.common.*;
import cn.voicelab.replay.compare.TrialDiff;
import cn.voicelab.replay.model.*;
import cn.voicelab.replay.engine.*;
import java.util.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import static cn.voicelab.common.Problem.require;

/** 断言和参考运行由操作者明确选定；仅接受服务端留存的成功依据。 */
@Service("mediaSuites")
public class Suites {
    public record Expect(int frame,String action,String field,long min,long max){}
    public record Choice(String scene,String baseline,String failure,List<Expect> expect){}
    public record Save(String requestId,String title,String parent,boolean revise,List<Choice> cases){}
    public record Item(Choice choice,String input,String rules,String reference,String build){}
    public record Frozen(int version,List<Item> cases){}
    public record Derive(String requestId,String title,String run){}
    private final Revisions revisions;
    private final RunStore runs;
    public Suites(Revisions revisions,RunStore runs){this.revisions=revisions;this.runs=runs;}
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public Revisions.Entry derive(Derive source){
        var item=runs.read(source.run());
        require(item.entry().mode().equals("LOOP"),"只可从实际本机合成投递生成接收版本");
        require(runs.access(source.run()).restorable(),"记录缺少可重放依据");
        var scene=VirtualReplay.received(item.scene(),item.trial().detail());
        return revisions.sceneVersion(new Revisions.Change(source.requestId(),source.title(),item.entry().scene(),false,
                Json.MAPPER.valueToTree(scene)),source.run());
    }
    @Transactional(isolation=Isolation.READ_COMMITTED)
    public Revisions.Entry freeze(Save data){
        require(data.cases()!=null&&!data.cases().isEmpty()&&data.cases().size()<=48,"每个集合可选 1 至 48 个用例");
        List<Item> items=new ArrayList<>();
        for(var c:data.cases()){
            require(c!=null&&c.expect()!=null&&c.expect().size()<=32,"每项最多配置 32 个断言");
            require(c.failure()!=null&&Set.of("","HANDSHAKE","DISCONNECT","NO_CLOSE","MALFORMED","CAPACITY","PROTOCOL").contains(c.failure()),
                    "请选择支持的预期失败类型");
            for(var e:c.expect())validate(e);
            var scene=revisions.scene(c.scene());
            String build=null,ref=null;
            if(c.baseline()!=null){
                var record=runs.read(c.baseline());
                var candidate=record.entry();
                require(candidate.state().equals("DONE")&&
                        Set.of("PASSED","RECOVERED","UNCHANGED").contains(candidate.outcome())&&
                        TrialDiff.full(record.trial().detail())&&record.trial().detail().checks().isEmpty(),
                        "基线须选取已通过且过程完整的原始运行");
                require(candidate.input().equals(scene.identity())&&record.scene().rules().equals(scene.rules()),
                        "基线与用例的输入或规则不一致");
                require(c.failure().isEmpty(),"正常通过的基线不能与预期失败同时冻结");
                if(candidate.mode().equals("LOOP"))require(!c.expect().isEmpty(),"真实回环的自动回归需明确至少一个检查范围");
                ref=candidate.fingerprint();build=candidate.build().digest();
            }
            items.add(new Item(c,scene.identity(),scene.rules(),ref,build));
        }
        var frozen=new Frozen(1,List.copyOf(items));
        return revisions.append("SUITE",data.requestId(),data.title(),data.parent(),data.revise(),null,
                "SET",Json.digest(frozen),frozen);
    }
    public Frozen get(String id){
        var version=revisions.get(id,"SUITE");
        var record=Json.read(version.body().toString(),Frozen.class);
        require(record.version()==1&&version.entry().fingerprint().equals(Json.digest(record)),"集合版本或内容不一致");
        return record;
    }
    private static void validate(Expect x){
        require(x!=null&&x.field()!=null&&x.action()!=null&&x.min()<=x.max()&&x.min()>=-60000&&x.max()<=2_000_000,
                "请核对断言范围");
        require(Set.of("pending","inFlight","written","cleared","enqueued","padding","peak","firstMs","endMs","lagMs").contains(x.field()),
                "断言字段无效");
        if(x.action().equals("FINAL"))return;
        require(x.frame()>=0&&x.frame()<Scenes.MAX_FRAMES&&
                Set.of("BEFORE_TAKE","TAKE","WRITE","CLEAR","CANCEL","REPLACE","SEAL").contains(x.action())&&
                !Set.of("peak","firstMs","endMs","lagMs").contains(x.field()),"请选择有效的帧与操作");
    }
}
