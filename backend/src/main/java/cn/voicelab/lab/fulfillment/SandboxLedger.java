package cn.voicelab.lab.fulfillment;

import java.util.HashMap;
import java.util.Map;
import static cn.voicelab.lab.fulfillment.Fulfillment.Step;

/** 每次预览或保存重新创建。回滚只影响当前余额，不抹去曾经发生的写入。 */
final class SandboxLedger {
    record Receipt(String code,String detail,boolean replay,int change){}
    private record Record(String action,String object,Receipt receipt){}
    private final Map<String,Record> requests=new HashMap<>();
    private final Map<String,Integer> active=new HashMap<>();
    private final boolean available;
    private int submitted,created,reversed,replayed,pending;

    SandboxLedger(boolean available){this.available=available;}

    Receipt request(Step step){
        submitted++;
        if(!available)return new Receipt("UNAVAILABLE","没有工具适配器，未取得回执",false,0);
        Record prior=requests.get(step.key());
        if(prior!=null){
            if(!prior.action().equals(step.action())||!prior.object().equals(step.object()))
                return new Receipt("CONFLICT","同一请求号改了动作或对象，拒绝执行",false,0);
            if(!"TIMEOUT".equals(prior.receipt().code())){
                replayed++;
                return new Receipt(prior.receipt().code(),"重放首次回执，不重复操作。"+prior.receipt().detail(),true,0);
            }
            // 超时不是终态。同号同参数的确定回执可以补全这一次请求的结果。
            pending--;
        }
        Receipt result=execute(step);
        requests.put(step.key(),new Record(step.action(),step.object(),result));
        return result;
    }

    private Receipt execute(Step s){
        if("TIMEOUT".equals(s.receipt())){
            pending++;
            return new Receipt("TIMEOUT","未得到确定回执，不能判断是否已写入",false,0);
        }
        if("REJECT".equals(s.receipt()))
            return new Receipt("REJECT","工具拒绝请求，未更改状态",false,0);
        if("SUBMIT".equals(s.action())){
            created++;
            active.merge(s.object(),1,Integer::sum);
            return new Receipt("OK","模拟新增 1 笔，累计新增 "+created+" 笔",false,1);
        }
        if(count(s.object())==0)return new Receipt("REJECT","该对象没有可回滚的记录，未更改状态",false,0);
        reversed++;
        active.merge(s.object(),-1,Integer::sum);
        return new Receipt("OK","模拟回滚 1 笔，原提交历史保留",false,-1);
    }

    int count(String object){return active.getOrDefault(object,0);}
    int requests(){return submitted;}
    int confirmedWrites(){return created;}
    Integer writes(){return known()?created:null;}
    Integer rollbacks(){return known()?reversed:null;}
    Integer replayed(){return available?replayed:null;}
    Integer balance(){return known()?created-reversed:null;}
    boolean known(){return available&&pending==0;}
}
