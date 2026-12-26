package cn.voicelab.lab.fulfillment;

import cn.voicelab.lab.trials.TrialStore;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.lab.fulfillment.Fulfillment.*;

/** 仅保存服务端从白名单输入重算的结果，历史对练不进入沙箱提交路径。 */
@Service
public class FulfillmentService {
    private final LabEvidence history;
    private final TrialStore store;

    FulfillmentService(LabEvidence history,TrialStore store){
        this.history=history;
        this.store=store;
    }

    public Catalog catalog(){
        return new Catalog(Scenarios.ALL,Scenarios.RECEIPTS,Scenarios.AUDIO,history.history());
    }

    public Result lab(String id){return history.read(id);}

    public Result preview(Input input){return new Sandbox(Scenarios.checked(input)).run();}

    public String save(Save request){
        require(request!=null,"请提供试验条件");
        Input input=Scenarios.checked(request.input());
        Result result=new Sandbox(input).run();
        String title=Scenarios.resolve(input.scenario()).name()+" · "+input.steps().size()+" 步模拟";
        return store.save("fulfillment",request.requestId(),title,input,result);
    }
}
