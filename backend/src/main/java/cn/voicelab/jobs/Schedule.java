package cn.voicelab.jobs;

import cn.voicelab.common.Problem;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

@Component
final class Schedule {
    private final JdbcTemplate db;
    Schedule(JdbcTemplate db){ this.db=db; }

    static List<Plan.Step> all(List<String> samples,List<String> targets,int repeats,boolean paired){
        var steps=new ArrayList<Plan.Step>();
        for(int round=1;round<=repeats;round++){
            for(int i=0;i<samples.size();i++){
                for(int j=0;j<targets.size();j++){
                    int index=(i+round-1+j)%targets.size();
                    steps.add(new Plan.Step(samples.get(i),targets.get(index),
                            paired?"B":String.valueOf((char)(65+index)),round,"",false));
                }
            }
        }
        return steps;
    }

    // 继续比较一次局部复测时，沿用它实际拥有的题次，不能把第 2 遍扩成第 1、2 遍。
    static List<Plan.Step> follow(List<Plan.Step> source,String slot,List<String> samples,String target){
        Set<String> wanted=new HashSet<>(samples);
        var steps=source.stream().filter(s->s.slot().equals(slot)&&wanted.contains(s.sample()))
                .map(s->new Plan.Step(s.sample(),target,"B",s.round(),"",false)).toList();
        require(steps.stream().map(Plan.Step::sample).distinct().count()==wanted.size(),"基线中不存在选定的题目");
        return steps;
    }

    // 补跑完全由已结束任务的明细推导。浏览器只能选择原执行编号，不能修改目标和轮次。
    List<Plan.Step> select(Plan.Input input,Plan previous,String basis,String slot,String routeHash){
        var selection=input.selection();
        var chosen=selection.runs();
        require(chosen!=null && !chosen.isEmpty() && chosen.size()<=2000 &&
                new HashSet<>(chosen).size()==chosen.size(),"请选择不重复的执行记录");
        boolean retry=selection.job().equals(basis) && !basis.isBlank();
        require("FIXED".equals(previous.scope()) && previous.repeats()==input.repeats() &&
                previous.mode().equals(input.mode()) && (previous.routeHash()==null || previous.routeHash().equals(routeHash)),
                "原任务的线路或轮次已变更，请另建评测");
        if(!retry)require(previous.targets().equals(input.targets()) && previous.samples().equals(input.samples()) &&
                previous.basis().equals(basis) && previous.basisSlot().equals(slot),"补跑必须沿用原有计划");
        var pending=new HashSet<>(chosen);
        var steps=new ArrayList<Plan.Step>();
        db.query("""
                SELECT r.id,r.sample_id,r.target_id,r.slot,r.round_no,r.status,r.reused_id
                FROM vl_run r JOIN vl_job j ON j.id=r.job_id
                WHERE r.job_id=? AND j.status IN ('COMPLETED','CANCELLED','FAILED','PARTIAL','INTERRUPTED')
                ORDER BY r.ordinal_no
                """,rs->{
            String id=rs.getString(1),sample=rs.getString(2),target=rs.getString(3),sourceSlot=rs.getString(4);
            int round=rs.getInt(5);
            boolean picked=pending.remove(id);
            if(retry && !picked && rs.getString(7)!=null)picked=pending.remove(rs.getString(7));
            if(retry){
                if(!picked)return;
                require(sourceSlot.equals(slot) && input.samples().contains(sample),"复测项和基线不一致");
                steps.add(new Plan.Step(sample,input.targets().get(0),"B",round,id,false));
            }else{
                if(picked)require(Set.of("CANCELLED","FAILED").contains(rs.getString(6)),"不能补跑已成功的通话");
                steps.add(new Plan.Step(sample,target,sourceSlot,round,id,!picked));
            }
        },selection.job());
        require(pending.isEmpty() && !steps.isEmpty(),"找不到对应的已结束任务或通话");
        require(new HashSet<>(steps.stream().map(Plan.Step::sample).toList()).equals(new HashSet<>(input.samples())),
                "样本与本次复测范围不一致");
        return steps;
    }
}
