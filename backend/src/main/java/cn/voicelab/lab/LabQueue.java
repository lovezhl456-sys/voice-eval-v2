package cn.voicelab.lab;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import cn.voicelab.library.Library;
import cn.voicelab.systems.*;
import java.util.*;
import java.math.BigDecimal;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.lab.Experiment.*;

@Service
public class LabQueue {
    private final JdbcTemplate db;
    private final Targets targets;
    private final ModelRoles roles;
    private final Library library;
    private final SourceAudio voices;
    private final ListeningJudge judge;
    private final Conversation conversation;
    private final TransactionTemplate tx;
    private final AudioStore audio;
    public LabQueue(JdbcTemplate db,Targets targets,ModelRoles roles,Library library,SourceAudio voices,
            ListeningJudge judge,Conversation conversation,TransactionTemplate tx,AudioStore audio){
        this.db=db;this.targets=targets;this.roles=roles;this.library=library;this.voices=voices;
        this.judge=judge;this.conversation=conversation;this.tx=tx;this.audio=audio;
    }
    private Target interactive(String id){
        var t=targets.get(id);
        targets.check(t);require(t.interactive(),"请选择支持实时收发的语音系统");return t;
    }
    public Plan preview(Input input){
        require(input!=null&&input.kind()!=null&&Set.of("JUDGE","DUPLEX","MIC").contains(input.kind()),"请选择实验类型");
        var in=new Input(input.kind(),Problem.label(input.title(),140,"实验名称"),input.seconds(),safe(input.opener(),80),
            safe(input.customer(),64),safe(input.assistant(),64),safe(input.goal(),1500),safe(input.instruction(),1500),
            safe(input.policy(),64),safe(input.judge(),64),safe(input.source(),250),input.fromMs(),input.toMs(),
            safe(input.rubric(),1600),safe(input.ledger(),160));
        var proof=new ArrayList<Object>();proof.add("lab-1");proof.add(in);
        var notices=new ArrayList<String>();
        BigDecimal amount=BigDecimal.ZERO;boolean external=false;
        if(in.kind().equals("JUDGE")){
            require(!in.rubric().isBlank(),"请填写本次评审标准");
            var tracks=voices.read(in.source(),in.fromMs(),in.toMs());
            proof.add(tracks.hash());
            notices.add("授权区间 "+tracks.start()+" 至 "+tracks.end()+" ms，音频指纹 "+tracks.hash().substring(0,16));
            if(!in.judge().isBlank()){
                var t=roles.get(in.judge(),"JUDGE");proof.add(t);
                external=true;amount=t.config().reserve();
                notices.add(t.name()+" · "+t.revision()+" 接收授权区间的客户、助手、混合音频和本次评审标准。不会收到先前分数。");
            }else notices.add("只计算本地音量和重叠，不提供语义分数");
        }else{
            require(in.seconds()>=2&&in.seconds()<=180,"对话长度限 2 至 180 秒");
            var assistant=interactive(in.assistant());proof.add(assistant);
            external=assistant.external();amount=assistant.config().reserve();
            if(assistant.gptCascade())notices.add("助手语音在本机识别和合成。转写、上文及指令发给 OpenAI GPT，与 9989 共用每日 50 美元。");
            notices.add("助手 "+assistant.name()+" · "+assistant.revision()+" 接收"+(in.kind().equals("MIC")?"麦克风":"客户")+"音频和公开指令");
            if(in.kind().equals("DUPLEX")){
                require(!in.goal().isBlank(),"请填写客户目标");
                var s=library.get(in.opener());
                require(s.source().equals("USER") && s.mode().equals("SINGLE"),"请选择自己的单轮开场录音");
                require(s.spec().durationMs()<in.seconds()*1000,"通话时长需要超过开场录音");
                proof.add(s.fingerprint());
                var t=interactive(in.customer());proof.add(t);
                external|=t.external();amount=amount.add(t.config().reserve());
                if(t.gptCascade())notices.add("模拟客户语音在本机识别和合成。客户目标、转写及上文发给 OpenAI GPT，与 9989 共用每日 50 美元。");
                notices.add("客户 "+t.name()+" · "+t.revision()+" 接收私有目标和助手声音。双方声音将被记录");
                if(t.kind().equals("ECHO")||assistant.kind().equals("ECHO"))notices.add("本机回声只校验音频通路，不提供智能对话");
                if(!in.policy().isEmpty()){
                    require(t.kind().equals("CASCADE"),"动态策略需搭配支持更新意图的内置级联客户");
                    var p=roles.get(in.policy(),"POLICY");proof.add(p);external=true;
                    amount=amount.add(p.config().reserve().multiply(BigDecimal.valueOf(3)));
                    notices.add(p.name()+" 接收客户目标、当前回答和模拟记录。单通最多更新 3 次");
                }
            }
        }
        return new Plan(in,notices,external,amount,Json.digest(proof));
    }
    private static String safe(String raw,int max){
        String text=Objects.toString(raw,"").strip();
        require(text.length()<=max,"实验参数过长");return text;
    }
    @Transactional
    public Map<String,String> submit(Submit body){
        var plan=preview(body.input());
        require(plan.signature().equals(body.signature()),"计划有变化，请重新核对材料和目标");
        require(body.requestId()!=null && body.requestId().matches("[a-zA-Z0-9_-]{12,80}"),"提交编号无效");
        require(!plan.external()||body.authorized(),"请确认外发材料与费用");
        require(body.budget()!=null&&body.budget().scale()<=6&&body.budget().compareTo(plan.estimate())>=0&&
            body.budget().compareTo(BigDecimal.valueOf(10000))<=0,"费用预留不足或超出限制");
        db.update("""
            INSERT INTO vl_lab_job(id,request_id,kind,title,status,plan,budget,signature)
            VALUES(?,?,?,?,'QUEUED',?,?,?) ON DUPLICATE KEY UPDATE id=id
            """,UUID.randomUUID().toString(),body.requestId(),plan.input().kind(),plan.input().title(),
                Json.write(plan),body.budget(),plan.signature());
        var actual=db.queryForMap("SELECT id,signature FROM vl_lab_job WHERE request_id=? FOR UPDATE",body.requestId());
        require(plan.signature().equals(actual.get("signature")),"该提交编号已用于其他实验");
        return Map.of("id",actual.get("id").toString());
    }
    public void cancel(String id){
        require(db.update("""
           UPDATE vl_lab_job SET ended=IF(status='QUEUED',NOW(3),NULL),
            status=IF(status='QUEUED','CANCELLED','STOPPING') WHERE id=? AND status IN ('QUEUED','RUNNING')
           """,id)==1,"任务已结束");
    }
    public List<Map<String,Object>> list(){
        return db.queryForList("""
            SELECT id,title,status,kind,notice,mixed,plan->>'$.input.source' source,plan->>'$.input.assistant' target,
            plan->>'$.input.customer' customer,SHA2(JSON_ARRAY(plan->>'$.input.goal',plan->>'$.input.instruction',
            plan->>'$.input.ledger',plan->>'$.input.policy'),256) scenario,plan->>'$.input.opener' opener,plan->>'$.input.judge' judge,
            plan->>'$.input.rubric' rubric,result->>'$.digest' digest,result->>'$.decision' decision,
            result->>'$.score' score,result->>'$.assisted' assisted,result->>'$.duration' duration,
            result->>'$.endedByUser' endedByUser,result->>'$.mutedByUser' mutedByUser,
            result->>'$.answered' answered,DATE_FORMAT(created,'%Y-%m-%dT%H:%i:%sZ') created
            FROM vl_lab_job ORDER BY created DESC,id
            """);
    }
    public Map<String,Object> details(String id){
        var rows=db.queryForList("SELECT id,title,status,kind,plan,budget,result,notice,caller,assistant,mixed FROM vl_lab_job WHERE id=?",id);
        if(rows.isEmpty())throw new Problem(404,"未找到实验记录");
        var r=rows.get(0);
        for(String k:List.of("plan","result"))if(r.get(k)!=null)r.put(k,Json.parse(r.get(k).toString()));
        return r;
    }
    public Object signal(String id,Signal command){return conversation.signal(id,command);}

    // 调用方已经持有同库媒体锁。由同一个调度器按创建时间决定先执行哪种实验。
    public boolean dispatch(BooleanSupplier stopping){
        db.update("""
            UPDATE vl_lab_job SET status='INTERRUPTED',ended=NOW(3),notice='服务中断，未自动重拨或复判'
            WHERE status IN ('RUNNING','STOPPING')
            """);
        var next=db.queryForList("""
            SELECT id,plan,signature,budget FROM vl_lab_job l WHERE status='QUEUED'
            AND NOT EXISTS (SELECT 1 FROM vl_job WHERE status='QUEUED' AND created<=l.created)
            ORDER BY created,id LIMIT 1
            """);
        if(next.isEmpty())return false;
        var row=next.get(0);
        String id=row.get("id").toString();
        if(db.update("UPDATE vl_lab_job SET status='RUNNING',started=NOW(3) WHERE id=? AND status='QUEUED'",id)==0)return true;
        try{
            var plan=Json.read(row.get("plan").toString(),Plan.class);
            var checked=preview(plan.input());
            require(checked.signature().equals(row.get("signature")) && checked.estimate().compareTo((BigDecimal)row.get("budget"))<=0,
                    "授权计划或接入版本已经变化");
            var stop=new BooleanSupplier(){
                long last;
                public boolean getAsBoolean(){
                    if(stopping.getAsBoolean())return true;
                    if(System.nanoTime()-last<200000000L)return false;
                    last=System.nanoTime();
                    return !"RUNNING".equals(db.queryForObject("SELECT status FROM vl_lab_job WHERE id=?",String.class,id));
                }
            };
            if(stop.getAsBoolean())throw new CancellationException();
            var result=plan.input().kind().equals("JUDGE")?judge.evaluate(plan.input()):conversation.run(id,plan.input(),stop);
            tx.executeWithoutResult(s->{
                int saved=db.update("""
                    UPDATE vl_lab_job SET status='COMPLETED',ended=NOW(3),result=?,caller=?,assistant=?,mixed=?
                    WHERE id=? AND status='RUNNING'
                    """,Json.write(result.data()),audio.save(result.caller()),audio.save(result.assistant()),
                        audio.save(Audio.mix(result.caller(),result.assistant())),id);
                if(saved==0)throw new CancellationException();
            });
        }catch(Exception ex){
            db.update("""
              UPDATE vl_lab_job SET status=IF(status='STOPPING','CANCELLED','FAILED'),ended=NOW(3),notice=? WHERE id=?
              """,ex instanceof CancellationException?"已停止，已发送的请求仍可能计费":Problem.reason(ex),id);
        }
        return true;
    }
}
