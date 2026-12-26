package cn.voicelab.reports.issues;

import cn.voicelab.common.Problem;
import java.util.*;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.reports.issues.IssueEvidence.*;

/** 一次拆合只追加一条事件，两个问题都能追溯到相同的序号。处置以原始通话为单位。 */
public final class IssueHistory {
    public record Event(String requestId,String action,String issue,long version,String other,long otherVersion,
                 String run,String source,String title,String symptom,int turn,Integer ms,String note){}
    record Log(long seq,String at,Event event){}
    record Pin(String run,int turn,Integer ms){}
    record View(String id,long version,String title,String symptom,String state,List<Pin> links,
                Map<String,String> checks,String merged,List<Log> log){}
    static final class Case {
        final String id;
        final Map<String,Pin> links=new LinkedHashMap<>();
        final Map<String,String> checks=new LinkedHashMap<>();
        final List<Log> history=new ArrayList<>();
        String title,symptom,state="已确认",merged="";
        long version;
        Case(String id,String title,String symptom){this.id=id;this.title=title;this.symptom=symptom;}
        void append(Log log){history.add(log);version=log.seq;}
        View view(){return new View(id,version,title,symptom,state,List.copyOf(links.values()),checks,merged,history);}
    }
    final Map<String,Case> cases=new LinkedHashMap<>();
    IssueHistory(List<Log> history){history.forEach(this::apply);}
    private Case active(String id,long version){
        Case c=cases.get(id);
        if(c==null||c.version!=version||!c.merged.isEmpty())throw new Problem(409,"记录已变化或已合并，请刷新后重试");
        return c;
    }
    void validate(Event e,Map<String,Run> data){
        require(e!=null&&e.action!=null&&e.run!=null,"请选择来源和操作");
        Problem.label(e.note,600,"依据或处置说明");
        require((e.title==null||e.title.length()<=100)&&(e.symptom==null||e.symptom.length()<=32)
                &&(e.issue==null||e.issue.length()<=64)&&(e.other==null||e.other.length()<=64)
                &&(e.source==null||e.source.length()<=36),"请核对问题和来源标识");
        if(Set.of("OPEN","SPLIT","CORRECT").contains(e.action))Problem.label(e.title,100,"问题名称");
        Run r=data.get(e.run);
        require(r!=null&&r.recorded(),"请选择已结束固定任务中的原始通话，不能使用旧记录引用或缺测项");
        require(e.turn>=1&&e.turn<=r.turns()&&(e.ms==null||e.ms>=0&&e.ms<r.duration()),"话轮或听点超出原录音范围");
        if("OPEN".equals(e.action)){
            require(e.version==0&&!cases.containsKey(e.requestId)&&e.symptom!=null&&
                    ("MANUAL".equals(e.symptom)||r.symptoms().contains(e.symptom)),"请选择此通话的症状或人工标记");
            return;
        }
        var c=active(e.issue,e.version);
        require(!"已撤销".equals(c.state)||"REOPEN".equals(e.action),"该问题已撤销，请先重新确认");
        if("LINK".equals(e.action)){
            require(!c.links.containsKey(r.id()),"该原始记录已关联");
            var first=data.get(c.links.values().iterator().next().run);
            require(first!=null&&r.scope().equals(first.scope()),"不同系统系列、场景、线路或规则不能合并");
            require("MANUAL".equals(c.symptom)||r.symptoms().contains(c.symptom),"关联的原记录应有相同症状");
            return;
        }
        if("VERIFY".equals(e.action)){
            Run from=data.get(e.source);
            require(from!=null&&c.links.containsKey(from.id())&&r.same(from)&&r.later(from),
                    "验证需要之后另一批次的同系列、同题同遍、同输入、同线路和规则的新采证据");
            require(r.passes(c.symptom)&&!c.links.containsKey(r.id()),"新采记录未达标或证据不足");
            Run before=data.get(c.checks.get(e.source));
            require(before==null||r.later(before),"请选择比上次验证更新的记录");
            for(String id:c.links.keySet()){
                var linked=data.get(id);
                require(linked==null||!linked.same(r)||r.later(linked),"验证时间不能早于同题的最近问题");
            }
            return;
        }
        require(c.links.containsKey(e.run),"原通话未关联此问题");
        switch(e.action){
            case "UNLINK","SPLIT"->require(c.links.size()>1,"保留至少一条原证据，如需撤销请更正记录");
            case "MERGE"->{
                var other=active(e.other,e.otherVersion);
                var evidence=data.get(other.links.values().iterator().next().run);
                require(other!=c&&!"已撤销".equals(other.state)&&other.symptom.equals(c.symptom)&&
                        evidence!=null&&evidence.scope().equals(r.scope()),
                        "只能合并同条件的同一症状，请重新选择");
            }
            case "HANDLE","CORRECT","REOPEN","DISMISS"->{}
            default->throw new Problem("不支持该操作");
        }
    }
    void apply(Log log){
        Event e=log.event;
        Pin pin=new Pin(e.run,e.turn,e.ms);
        if("OPEN".equals(e.action)){
            Case c=new Case(e.requestId,e.title,e.symptom);
            c.links.put(e.run,pin);c.append(log);cases.put(c.id,c);return;
        }
        Case c=cases.get(e.issue);
        switch(e.action){
            case "HANDLE"->c.state="待验证";
            case "DISMISS"->c.state="已撤销";
            case "REOPEN"->c.state="已确认";
            case "CORRECT"->{c.title=e.title;c.links.put(e.run,pin);c.state="已更正";}
            case "LINK"->{c.links.put(e.run,pin);c.state="已确认";}
            case "VERIFY"->{
                c.checks.put(e.source,e.run);
                c.state=c.checks.keySet().containsAll(c.links.keySet())?"已验证":"部分已验证";
            }
            case "UNLINK","SPLIT"->{
                Pin prior=c.links.remove(e.run);
                c.checks.remove(e.run);c.state="关联已变更";
                if("SPLIT".equals(e.action)){
                    Case split=new Case(e.requestId,e.title,c.symptom);
                    split.links.put(e.run,prior);split.append(log);cases.put(split.id,split);
                }
            }
            case "MERGE"->{
                Case target=cases.get(e.other);
                c.links.forEach(target.links::putIfAbsent);
                target.state="关联已变更";target.append(log);
                c.state="已合并";c.merged=target.id;
            }
            default->throw new IllegalStateException("未知的问题变更");
        }
        c.append(log);
    }
}
