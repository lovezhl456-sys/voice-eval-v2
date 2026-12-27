package cn.voicelab.answers.semantics;

import cn.voicelab.answers.JudgeReceipt;
import cn.voicelab.common.*;
import cn.voicelab.labeling.semantic.SemanticInput;
import cn.voicelab.labeling.semantic.SemanticInput.*;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import java.util.*;
import java.util.concurrent.*;
import static cn.voicelab.common.Problem.require;

/** 授权范围在预览、提交和实际出队时复核。并发仅限单题，未知费用停止本批尚未发送的题目。 */
@Service
public final class SemanticTasks {
    private final SemanticInput source;
    private final SemanticRecords records;
    private final SemanticEngine engine;
    private final TransactionTemplate tx;
    private final ExecutorService workers=Executors.newFixedThreadPool(3,Thread.ofPlatform().daemon().name("semantic-",0).factory());
    private volatile boolean stopping;
    SemanticTasks(SemanticInput source,SemanticRecords records,SemanticEngine engine,TransactionTemplate tx){
        this.source=source;this.records=records;this.engine=engine;this.tx=tx;
    }
    @PostConstruct void recover(){records.recover();}
    @PreDestroy void shutdown(){stopping=true;workers.shutdownNow();}
    public record Candidate(Pin pin,int attempt,int count,int characters){}
    public record Plan(String model,String processor,List<Candidate> entries,long maxNanoUsd,String signature){}
    public record Start(List<Pin> pins,String signature,boolean consent){}
    public record Started(String batch,int count){}
    public record Cancel(String batch){}
    public Plan preview(List<Pin> pins){
        var rows=source.verify(pins);
        var found=records.latest(rows);
        var candidates=new ArrayList<Candidate>();
        for(var s:rows){
            require(s.blocked().isBlank(),s.blocked());
            String key=s.pin().key();
            var old=found.get(key);
            require(old==null||!SemanticRecords.active(old.state())&&!"DONE".equals(old.state()),"题目已有草稿或正在处理，请重新选择");
            require(records.versions(key).isEmpty(),"题目已有人核准，保留人工版本");
            candidates.add(new Candidate(s.pin(),old==null?1:old.attempt()+1,s.passages().size(),
                    s.passages().stream().mapToInt(x->x.text().length()).sum()));
        }
        String version=engine.version();
        long limit=candidates.size()*(38000L*10000+2048L*40000);
        return new Plan(JudgeReceipt.MODEL,version,candidates,limit,Json.digest(List.of(JudgeReceipt.MODEL,version,candidates,limit)));
    }
    public synchronized Started start(Start s){
        require(s!=null&&s.consent(),"请确认向 Astra 发送本次选区内的客户转写");
        var plan=preview(s.pins());
        require(plan.signature().equals(s.signature()),"授权范围或模型版本已变，请重新预览");
        require(!stopping&&records.busy()+plan.entries().size()<=200,"正在处理其他批次，请稍后重试");
        String batch=UUID.randomUUID().toString().replace("-","");
        tx.executeWithoutResult(status->{
            for(var c:plan.entries())records.enqueue(c.pin(),c.attempt(),batch,plan.processor(),plan.signature());
        });
        for(var c:plan.entries())workers.execute(()->dispatch(c.pin(),batch,plan.processor()));
        return new Started(batch,plan.entries().size());
    }
    private void dispatch(Pin pin,String batch,String processor){
        boolean sent=false;
        try{
            if(stopping)return;
            var s=source.verify(List.of(pin)).getFirst();
            require(s.blocked().isEmpty()&&records.versions(pin.key()).isEmpty(),"当前选区已变更或已核准");
            if(stopping||!records.running(pin,batch))return;
            sent=true;
            var result=engine.run(s,processor,()->stopping);
            String state=result.state();
            SemanticRules.Checked data=null;
            if("DONE".equals(state)){
                try{data=SemanticRules.inspect(s,result.draft(),false);}
                catch(Problem e){state="INVALID";}
            }
            records.complete(pin,batch,state,result,data);
            if("BUSY".equals(state)||"BUDGET".equals(state))records.cancel(batch);
        }catch(RuntimeException e){
            records.failed(pin,batch);
            if(sent)records.cancel(batch);
        }
    }
    public int cancel(Cancel request){
        require(request!=null&&request.batch()!=null&&request.batch().matches("[a-f0-9]{32}"),"请核对语义批次");
        return records.cancel(request.batch());
    }
    public Object states(List<String> keys){return records.attempts(keys,false);}
}
