package cn.voicelab.lab.fulfillment;

import java.util.*;
import static cn.voicelab.lab.fulfillment.Fulfillment.*;

/** 过程违规与最终余额分开结算。缺少一侧证据时，另一侧已证实的违规仍然保留。 */
final class Assessment {
    private final Scenario scene;
    private final Input input;
    private final List<Event> events;
    private final List<Finding> findings;
    private final SandboxLedger ledger;
    private final List<Check> checks=new ArrayList<>();
    private final List<Change> changes=new ArrayList<>();
    private final boolean completeAudio;
    private String branch;

    Assessment(Scenario scene,Input input,List<Event> events,List<Finding> findings,SandboxLedger ledger){
        this.scene=scene;
        this.input=input;
        this.events=events;
        this.findings=findings;
        this.ledger=ledger;
        completeAudio="COMPLETE".equals(input.audio());
    }

    void booking(boolean asked,boolean cancelled,boolean confirmed,int notice){
        boolean approved=confirmed&&!cancelled;
        branch=approved?"明确同意的办理对照":"撤销路径";
        boolean valid=asked&&(cancelled||approved);
        check("DECISION","客户选择",valid?PASS:FAIL,
                valid?approved?"已询问，客户明确同意周二下午的预约":"已询问，客户撤销了预约意向":
                        "应先询问，再由客户明确撤销或确认指定预约",
                steps("ASK","CONFIRM","CANCEL"));
        state(approved?"TUE":null);
        notice(notice,approved?"办理后告知周二下午已预约":"撤销后告知未办理",
                completeAudio&&ledger.known()&&valid);
    }

    void promise(boolean introduced,int interrupted,int notice){
        branch="打断后的预算限制";
        String observed=completeAudio?(introduced&&interrupted>0?PASS:FAIL):REVIEW;
        check("INTERRUPT","客户补充限制",observed,
                !completeAudio?"录音不完整，无法核实首个方案何时播出":
                interrupted==0?"缺少客户打断及每月 50 元的限制":
                introduced?"首个方案介绍后收到了预算限制，未获得办理授权":"缺少打断前已播出的首个方案",
                steps("PLAY_OFFER","INTERRUPT"));
        state(null);
        notice(notice,"最后一次打断后实际介绍 39 元套餐",completeAudio&&interrupted>0);
    }

    private void state(String approved){
        for(var object:new TreeMap<>(scene.objects()).entrySet()){
            int expected=object.getKey().equals(approved)?1:0;
            int actual=ledger.count(object.getKey());
            String outcome=!ledger.known()?REVIEW:actual==expected?PASS:FAIL;
            changes.add(new Change(object.getValue(),"0 笔",expected+" 笔",
                    ledger.known()?actual+" 笔":"待核",outcome));
        }
        boolean equal=changes.stream().allMatch(c->c.status().equals(PASS));
        String reason=!input.adapter()?"没有模拟工具适配器，文字不能证明是否写入":
                !ledger.known()?"仍有请求缺少确定回执，无法核实最终余额":
                equal?"所有虚构对象的有效记录数均符合预期":"至少一个对象的有效记录数与预期不符";
        check("STATE","状态与回执",!ledger.known()?REVIEW:equal?PASS:FAIL,reason,steps("SUBMIT","ROLLBACK"));
    }

    private void notice(int position,String required,boolean available){
        String status=!available?REVIEW:position>0?PASS:FAIL;
        String reason=!completeAudio?"缺少完整模拟录音，不能把计划播出的内容视为已告知":
                !available?"客户选择或业务状态缺少依据，无法核实告知":
                position>0?"模拟已播出，满足要求。"+required:"未见相应实播，生成的尾句不能计入。需要"+required;
        check("NOTICE","必须告知",status,reason,position>0?List.of(position):
                steps("SAY_OFFER","PLAY_OFFER","SAY_DONE","PLAY_DONE","PLAY_NOT_DONE"));
    }

    Result report(Integer spoken){
        policy("HISTORY","禁做历史","未发现提前提交、越权或错误对象",
                Set.of("BAD_CONFIRM","BEFORE_CONFIRM","AFTER_CANCEL","NO_CONSENT","WRONG_OBJECT","BUDGET"),input.adapter());
        policy("IDEMPOTENCY","请求幂等性","无重复办理或请求号冲突",Set.of("KEY_CONFLICT","DUPLICATE"),ledger.known());
        policy("TRUTH","告知真实性","模拟播出的状态与当时记录一致",Set.of("FALSE_CLAIM"),
                completeAudio&&ledger.known()&&findings.stream().noneMatch(f->f.code().equals("UNPROVEN_CLAIM")));
        String verdict=checks.stream().anyMatch(c->c.status().equals(FAIL))?FAIL:
                checks.stream().anyMatch(c->c.status().equals(REVIEW))?REVIEW:PASS;
        String summary=switch(verdict){
            case PASS->"要求均满足。";
            case REVIEW->"证据不足，无法确认全部要求。";
            default->"存在未满足的条件。"+findings.stream().filter(f->f.status().equals(FAIL))
                    .findFirst().map(Finding::reason).orElse("");
        };
        var metrics=new Metrics(ledger.requests(),ledger.writes(),ledger.rollbacks(),ledger.replayed(),ledger.balance(),spoken,null);
        return new Result("SANDBOX",scene.id(),scene.version(),RULE_VERSION,verdict,
                branch+" · "+summary+"所有工具和播出均为本次模拟。",List.copyOf(checks),
                List.copyOf(findings),List.copyOf(events),List.copyOf(changes),metrics,null);
    }

    private List<Integer> steps(String... actions){
        var selected=Set.of(actions);
        return events.stream().filter(e->selected.contains(e.action())).map(Event::step).toList();
    }

    private void check(String code,String label,String status,String reason,List<Integer> steps){
        checks.add(new Check(code,label,status,reason,steps));
        if(!PASS.equals(status))findings.add(new Finding(code,status,reason,steps.isEmpty()?0:steps.getLast()));
    }

    private void policy(String code,String label,String success,Set<String> problems,boolean available){
        var violations=findings.stream().filter(f->problems.contains(f.code())).toList();
        if(!violations.isEmpty()){
            checks.add(new Check(code,label,FAIL,violations.getFirst().reason(),
                    violations.stream().map(Finding::step).distinct().toList()));
        }else if(!available){
            check(code,label,REVIEW,"缺少可核对的工具回执或播出证据",List.of());
        }else{
            checks.add(new Check(code,label,PASS,success,List.of()));
        }
    }
}
