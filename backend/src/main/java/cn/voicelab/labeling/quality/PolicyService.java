package cn.voicelab.labeling.quality;

import cn.voicelab.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.labeling.quality.ReviewRules.*;
import static cn.voicelab.labeling.quality.ReviewCatalog.*;
import static cn.voicelab.labeling.quality.Evidence.*;

@Service
public class PolicyService {
    public record Create(String key,String operator,int risk,int sampleRate){}
    public record Action(String action,int epoch,String operator,boolean confirmed){}
    private final JdbcTemplate db;
    private final ReviewCatalog catalog;
    private final ReviewRounds rounds;
    private final Evidence evidence;
    private final PolicyGate gate;
    public PolicyService(JdbcTemplate db,ReviewCatalog catalog,ReviewRounds rounds,Evidence evidence,PolicyGate gate){
        this.db=db;this.catalog=catalog;this.rounds=rounds;this.evidence=evidence;this.gate=gate;
    }
    private long families(List<Window> entries){return entries.stream().map(Window::family).distinct().count();}
    @Transactional(readOnly=true)
    public Object dashboard(){
        var pools=catalog.pools();
        var cards=new ArrayList<Map<String,Object>>();
        for(var policy:evidence.policies("",false)){
            var pool=pools.remove(policy.key());
            var gauge=evidence.gauge(policy,pool);
            var data=new LinkedHashMap<String,Object>();
            data.put("policy",policy);data.put("gauge",gauge);
            data.put("available",families(evidence.available(policy,pool)));
            data.put("unprocessed",evidence.live(policy,pool,null).size());
            data.put("live",pool==null?0:pool.live().size());
            data.put("effective",enabled(policy,gauge)?picks(policy,pool,"").size():0);
            data.put("rounds",evidence.entries(policy));data.put("log",evidence.log(policy));
            cards.add(data);
        }
        var options=new ArrayList<Map<String,Object>>();
        pools.forEach((id,p)->options.add(Map.of("key",id,"scope",p.scope(),"live",p.live().size(),
                "holdout",families(p.holdout()),"candidates",p.holdout().size())));
        return Map.of("options",options,"cards",cards);
    }
    @Transactional
    public Object create(Create req){
        String name=reviewer(req.operator());
        require(req.key()!=null&&req.risk()>=1&&req.risk()<=5&&req.sampleRate()>=10&&req.sampleRate()<=100,
              "请设置 1% 至 5% 的容忍上限和 10% 至 100% 的抽检比例");
        var pool=catalog.pools().get(req.key());
        require(pool!=null&&FIELDS.contains(pool.scope().field()),"未找到匹配的低风险候选，请检查来源和模型版本");
        String id=ReviewRounds.key();
        db.update("""
          INSERT INTO vl_label_policy(id,scope_key,config,field_name,risk_pct,sample_pct,state,operator_name,notice)
          VALUES(?,?,?,?,?,?,'SHADOW',?,'等待独立留出抽审')
          """,id,req.key(),Json.write(pool.scope()),pool.scope().field(),req.risk(),req.sampleRate(),name);
        gate.change(id,"SHADOW",name,"仅试算，人工确认方式不变");
        return Map.of("id",id);
    }
    @Transactional
    public Object control(String id,Action req){
        String name=reviewer(req.operator());
        var p=evidence.policies(id,true).getFirst();
        if(p.epoch()!=req.epoch())throw new Problem(409,"轮次已变化，请刷新后重新核对");
        String action=Objects.toString(req.action(),"");
        if(action.equals("stop")){
            require(!"STOPPED".equals(p.state()),"本组已撤回");
            gate.change(id,"STOPPED",name,"主动撤回本组内部结果，保留历史证据");
            return Map.of("state","STOPPED");
        }
        if(action.equals("restart")){
            require(req.confirmed()&&Set.of("STOPPED","BLOCKED").contains(p.state()),"先停用原策略并确认使用新留出组");
            db.update("UPDATE vl_label_policy SET epoch=epoch+1 WHERE id=?",id);
            gate.change(id,"SHADOW",name,"重新试算，先前抽过的组不计入新证据");
            return Map.of("state","SHADOW");
        }
        var pool=catalog.pools().get(p.key());
        var gauge=evidence.gauge(p,pool);
        if(action.equals("sample")){
            require(p.state().equals("SHADOW")&&gauge.failed()==0&&gauge.stale()==0,"旧证据失效，请先核对当前轮次");
            var options=evidence.available(p,pool);
            int need=gauge.required()-gauge.sampled();
            require(need>0,"本轮抽样已够，请完成两席意见和裁决");
            var selected=ReviewCatalog.sample(options,need);
            var batch=build(p,"CALIBRATION",selected,options.size());
            return Map.of("round",batch.id(),"size",selected.size());
        }
        if(action.equals("enable")){
            require(req.confirmed()&&p.state().equals("SHADOW"),"请明确确认只启用本组低风险字段");
            require(gauge.ready(),"留出证据未通过，请核对独立组数、未决项、误放和失效项");
            gate.change(id,"ACTIVE",name,"启用低风险字段，抽检样本先由人核对");
            return apply(p,pool,null);
        }
        require(action.equals("collect")&&"ACTIVE".equals(p.state()),"当前状态不允许这项操作");
        if(!gauge.ready()){
            gate.fail(id,"留出证据不再适用，恢复人工");
            return Map.of("state","BLOCKED");
        }
        return apply(p,pool,null);
    }
    private ReviewRounds.Batch build(Policy p,String kind,List<Window> sample,int size){
        String title=("SPOT".equals(kind)?"采纳抽检":"留出校准")+" · "+p.scope().scene()+" · "+
                ("BOUNDARY".equals(p.scope().field())?"边界":"检索标签");
        return rounds.save(ReviewRounds.key(),Json.digest(sample),title,kind,p.scope().field(),"LOW",size,p.id(),sample);
    }
    // 处理新的空白录音时自动应用。用户显式启用前不做任何改动。
    @Transactional
    public void incoming(String annotation){
        if(db.queryForObject("SELECT COUNT(*) FROM vl_label_policy WHERE state='ACTIVE'",Integer.class)==0)return;
        var policies=evidence.policies("",true);
        var pools=catalog.pools();
        for(var p:policies)if(p.state().equals("ACTIVE")){
            var pool=pools.get(p.key());
            if(!evidence.gauge(p,pool).ready())gate.fail(p.id(),"适用条件或留出证据已变更，恢复人工");
            else apply(p,pool,annotation);
        }
    }
    private Map<String,Object> apply(Policy p,Pool pool,String doc){
        var live=new ArrayList<>(evidence.live(p,pool,doc));
        if(live.isEmpty())return Map.of("state","ACTIVE","added",0,"held",0);
        catalog.checkVersions(live);
        Collections.shuffle(live);
        // 批量按比例随机扣留，逐条到达时独立抽取，避免固定序号永远绕开抽检。
        int held=live.size()==1?(new Random().nextInt(100)<p.rate()?1:0):(int)Math.ceil(live.size()*p.rate()/100.0);
        var batch=held==0?null:build(p,"SPOT",live.subList(0,held),live.size());
        for(int i=0;i<live.size();i++){
            var w=live.get(i);
            Object predicted="TAG".equals(p.scope().field())?Map.of("tag",w.reference()):Map.of("startMs",w.start(),"endMs",w.end());
            db.update("""
              INSERT INTO vl_label_pick(policy_id,epoch,annotation_id,version,position_no,family_key,prediction,check_item)
              VALUES(?,?,?,?,?,?,?,?)
              """,p.id(),p.epoch(),w.id(),w.version(),w.index(),w.family(),Json.write(predicted),i<held?batch.items().get(i):null);
        }
        var result=new LinkedHashMap<String,Object>();
        result.put("state","ACTIVE");result.put("added",live.size()-held);result.put("held",held);
        if(batch!=null)result.put("round",batch.id());
        return result;
    }
    private boolean enabled(Policy p,Gauge g){return "ACTIVE".equals(p.state())&&g.ready();}
    private List<Map<String,Object>> picks(Policy p,Pool pool,String doc){
        if(pool==null)return List.of();
        Set<String> allowed=new HashSet<>();
        for(var w:pool.live())allowed.add(identity(w));
        var result=new ArrayList<Map<String,Object>>();
        for(var x:evidence.effective(p,doc)){
            if(!allowed.contains(x.get("annotation")+"/"+x.get("version")+"/"+x.get("itemIndex")))continue;
            x.put("prediction",Json.parse((String)x.get("prediction")));x.put("field",p.scope().field());
            x.put("policy",p.id());result.add(x);
        }
        return result;
    }
    @Transactional(readOnly=true)
    public Object effective(String doc){
        var active=evidence.policies("",false).stream().filter(p->p.state().equals("ACTIVE")).toList();
        if(active.isEmpty())return List.of();
        var pools=catalog.pools();
        var result=new ArrayList<Map<String,Object>>();
        for(var p:active){
            var pool=pools.get(p.key());
            if(enabled(p,evidence.gauge(p,pool)))result.addAll(picks(p,pool,doc));
        }
        return result;
    }
}
