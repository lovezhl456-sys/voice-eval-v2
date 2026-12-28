package cn.voicelab.jobs;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import cn.voicelab.evaluation.TurnTiming;
import cn.voicelab.evaluation.Playback;
import cn.voicelab.library.*;
import cn.voicelab.phone.Phones;
import cn.voicelab.systems.*;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

@Service
public class Planner {
    private final JdbcTemplate db;
    private final Targets targets;
    private final Library library;
    private final AudioStore audio;
    private final Phones phones;
    private final Connections connections;
    private final boolean benchmarks;
    private final Schedule schedule;
    public Planner(JdbcTemplate db,Targets targets,Library library,AudioStore audio,Phones phones,
                   Connections connections,Schedule schedule,@Value("${voice.benchmarks}") boolean benchmarks){
        this.schedule=schedule;this.db=db;this.targets=targets;this.library=library;this.audio=audio;this.phones=phones;
        this.connections=connections;this.benchmarks=benchmarks;
    }

    public Plan get(String id) {
        var rows=db.query("SELECT plan FROM vl_job WHERE id=?",(r,n)->Json.read(r.getString(1),Plan.class),id);
        if(rows.isEmpty())throw new Problem(404,"未找到该评测任务");
        return rows.get(0);
    }

    public Plan preview(Plan.Input input,boolean demo,boolean probe){
        return expand(input,demo,probe,null).plan();
    }
    Plan recheck(Plan stored){
        return expand(stored.input(),stored.scope().equals("DEMO"),false,stored.rules()).plan();
    }
    void checkLocalAccess(Plan plan,boolean admin){
        if(!admin&&plan.targets().stream().anyMatch(id->targets.get(id).localAsr()))
            throw new Problem(403,"运行本机识别器需要管理授权");
    }
    static String defaultRules(List<Sample> samples){
        return samples.stream().anyMatch(TurnTiming::applies)?TurnTiming.VERSION:TurnTiming.LEGACY;
    }

    record Expansion(Plan plan,List<Sample> samples,List<Target> targets){}
    // 先排除来电。它会登记来电用例，不能进入只读预览。
    Expansion fixed(Plan.Input input){
        require(input!=null&&!"INBOUND".equals(input.mode()),"仅固定回放可查看同题安排");
        return expand(input,false,false,null);
    }
    private Expansion expand(Plan.Input input,boolean demo,boolean probe,String frozenRules){
        require(input!=null && input.mode()!=null,"请选择评测方式");
        String mode=input.mode();
        boolean incoming=mode.equals("INBOUND");
        require(demo?mode.equals("DEMO"):Set.of("DIRECT","PHONE","PCMA","INBOUND").contains(mode),"不支持的评测方式");
        String scope=demo?"DEMO":incoming?"LIVE":"FIXED";
        var ids=incoming ? List.of(library.incoming().id()) : input.samples();
        require(ids!=null && !ids.isEmpty() && ids.size()<=400 && new HashSet<>(ids).size()==ids.size()
                && ids.stream().noneMatch(Objects::isNull),"请选择 1 至 400 条不同的录音");
        var systemIds=input.targets();
        require(systemIds!=null && !systemIds.isEmpty() && systemIds.size()<=5 && systemIds.stream().noneMatch(Objects::isNull)
                && new HashSet<>(systemIds).size()==systemIds.size(),"请选择 1 至 5 个不同版本");
        int repeats=input.repeats();
        int total=ids.size()*systemIds.size()*repeats;
        require(repeats>=1 && repeats<=10 && total<=2000,"每组重复 1 至 10 遍，每个任务最多 2000 通");
        String basis=input.basis()==null?"":input.basis();
        String slot=input.basisSlot()==null?"":input.basisSlot();
        if(incoming)require(total==1 && basis.isEmpty(),"自然来电单独记录，不能作为同题对比");
        Plan base=null;
        if(!basis.isEmpty()){
            require(systemIds.size()==1 && slot.matches("[A-E]"),"请选择一个有效的基线版本");
            base=get(basis);
            require(base.mode().equals(mode) && base.scope().equals(scope) && base.samples().containsAll(ids)
                    && base.repeats()==repeats,"请沿用基线的录音、线路和重复次数");
            Integer available=db.queryForObject("""
                SELECT count(*) FROM vl_run r JOIN vl_job j ON j.id=r.job_id
                WHERE r.job_id=? AND r.slot=? AND j.status IN ('COMPLETED','PARTIAL')
                AND r.status IN ('DONE','FAILED')
                """,Integer.class,basis,slot);
            require(available!=null && available>0 && available==(base.steps()==null?base.samples().size()*repeats:base.steps().stream().filter(step->step.slot().equals(input.basisSlot())).count()),"基线尚未完成或记录不完整");
        }else slot="";
        String routeHash=Json.digest(new TreeMap<>(phones.route(mode)));
        require(input.selection()==null || (scope.equals("FIXED") && input.selection().job()!=null),
                "示例与自然来电不能按项补跑");
        List<Plan.Step> steps;
        Plan selected=input.selection()==null?null:get(input.selection().job());
        if(selected!=null)steps=schedule.select(input,selected,basis,slot,routeHash);
        else if(base!=null && base.steps()!=null && base.steps().stream().filter(s->s.slot().equals(input.basisSlot())).count()<base.samples().size()*repeats)
            steps=Schedule.follow(base.steps(),slot,ids,systemIds.get(0));
        else steps=Schedule.all(ids,systemIds,repeats,!basis.isBlank());
        total=(int)steps.stream().filter(s->!s.reuse()).count();
        List<Sample> samples=library.ordered(ids);
        // 常规同题补跑、已提交计划和沿用基线的任务不得混用两版计时口径。
        String rules=base!=null?base.rules():selected!=null?selected.rules():frozenRules;
        if(rules==null)rules=defaultRules(samples);
        for(var s:samples) {
            require(TurnTiming.VERSION.equals(rules)||!TurnTiming.needsResponse(s),"旧计分口径无法检查续说后的接话，请新建评测");
            require(s.source().equals("DEMO")==demo && s.source().equals("LIVE")==incoming,
                    "示例、固定录音和来电不可混用");
            require(!s.source().equals("BENCH") || benchmarks,"请先启用公开基准");
        }
        List<String> disclosure=new ArrayList<>();
        long extended=samples.stream().filter(cn.voicelab.evaluation.ReplyCapture::enabled).count();
        if(extended>0)disclosure.add("含 "+extended+" 道延长收音用例。助手已起声或仍有待播内容时，最长保留到选区后 20 秒。接话仍按原观察窗和 3 秒标准判断。请留意通话时长与费用。");
        List<Target> list=new ArrayList<>();
        BigDecimal fee=BigDecimal.ZERO;
        boolean external=false;
        for(var id:systemIds){
            Target t=targets.get(id);
            require(t.kind().equals("DEMO")==demo,"离线示例有独立入口");
            long calls=steps.stream().filter(s->!s.reuse() && s.target().equals(id)).count();
            if(calls==0){list.add(t);continue;}
            targets.check(t);
            if(t.localAsr()){
                for(var sample:samples)Playback.requireAsrInput(sample,mode);
                if(probe)targets.probeLocal(t);
            }
            require(!t.kind().equals("WAV") || mode.equals("DIRECT"),"整段 WAV 接口只支持直接回放，请改选其他系统进行电话评测");
            require(!t.kind().equals("SIP") || mode.equals("PHONE") || mode.equals("PCMA"),"SIP 测试分机需选择电话回放");
            require(samples.stream().allMatch(s->t.supports(s.mode())),t.name()+" 不支持所选输入，请改用单轮录音或交互型系统");
            if(t.kind().equals("WAV"))require(samples.stream().noneMatch(s->s.source().equals("USER")&&
                    !s.spec().rule().isBlank()&&Json.parse(s.spec().rule()).has("labelEvent")),
                    "标注时序题需要边听边答的系统，整段 WAV 无法证明何时起声或停播");
            if(probe) connections.probe(t);
            if(t.external()){
                external=true;
                String text=switch(t.kind()) {
                    case "STREAM" -> "将连续录音和指令发送到已登记的本机流式适配器";
                    case "WAV" -> "把每条录音一次性发送至整段 WAV 服务";
                    case "CASCADE" -> "向识别端发送语音，向文字端发送转写、历史与指令，向合成端发送回复";
                    case "SIP" -> "向管理员预设的测试分机呼叫并传输录音";
                    default -> "将连续录音和任务指令发送到本机语音网关";
                };
                if(t.gptCascade()||t.gptPhone())
                    text="本机识别和合成。转写、对话上下文与指令发给 OpenAI 的 GPT-5.4 mini，按用量计费";
                if(t.gptLive())
                    text="录音和指令发给 OpenAI 的 GPT-Live-1.2，委派问题由 GPT-5.4 mini 回答，语音及文字均计费";
                if(t.needsGptConfirmation())text+="。与 9989 电话共用每日 50 美元额度，北京时间零点重置";
                if(t.config().prefetch())text+="，提前请求和首句预合成被撤销后仍可能计费";
                disclosure.add(t.name()+" · "+t.revision()+" — "+text);
            }
            require(t.config().reserve()!=null&&t.config().reserve().signum()>=0,"版本预留费用待核对，请重新登记后再试");
            fee=fee.add(t.config().reserve().multiply(BigDecimal.valueOf(calls)));
            list.add(t);
        }
        String title=Problem.label(input.title(),150,"任务名称");
        String signature=Json.digest(List.of(title,scope,mode,ids,samples.stream().map(Sample::fingerprint).toList(),
                list,repeats,basis,slot,routeHash,steps,rules));
        var result=new Plan(title,mode,scope,ids,systemIds,repeats,basis,slot,signature,total,fee,external,disclosure,input.selection(),steps,rules,routeHash);
        return new Expansion(result,samples,list);
    }

    public Plan demo(String basis) {
        List<String> samples=new ArrayList<>();
        boolean repair=basis!=null && !basis.isBlank();
        if(repair){
            Plan prior=get(basis);
            require(prior.mode().equals("DEMO") && prior.targets().equals(List.of("demo-base","demo-change")),
                    "请选择原始示例对比");
            samples.addAll(db.query("""
                SELECT a.sample_id FROM vl_run a JOIN vl_run b ON a.job_id=b.job_id AND a.sample_id=b.sample_id
                WHERE a.job_id=? AND a.slot='A' AND b.slot='B'
                AND a.result->>'$.verdict'='PASS' AND b.result->>'$.verdict'<>'PASS' ORDER BY a.ordinal_no
                """,(r,i)->r.getString(1),basis));
        }else{
            for(int i=0;i<24;i++){
                var key=audio.save(Audio.tone(320+i*8,i%2==0));
                String label=i%2==0?"上行":"下行";
                var s=library.save("DEMO",String.format("提示音 %02d · %s",i+1,label),"DEMO",
                        new Sample.Spec(List.of(key),label,"",0,360,"pcm",Integer.toString(i)),null,null);
                samples.add(s.id());
            }
        }
        return preview(new Plan.Input(repair?"离线示例 · 验证修复":"离线示例 · 同题对比","DEMO",samples,
                repair?List.of("demo-repair"):List.of("demo-base","demo-change"),1,repair?basis:"",repair?"B":"",null),true,false);
    }
}
