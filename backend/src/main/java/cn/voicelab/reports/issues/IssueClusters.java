package cn.voicelab.reports.issues;

import java.util.*;
import static cn.voicelab.reports.issues.IssueEvidence.*;

/** 症状只描述观察。同题同遍按实际输入、当前线路和规则追踪，不能把不同题目的通过拼成修复。 */
final class IssueClusters {
    private IssueClusters(){}
    record Step(String run,String state,boolean gap) {}
    record Group(Scope scope,String symptom,int affected,int judged,int occurrences,int attempts,
                 String first,String last,List<Step> steps) {}
    private static final class Track {
        int batch;
        Run failed,verified;
        boolean gap;
    }
    private static final class Peers {
        final List<Run> rows=new ArrayList<>(1);
        private final Map<String,Integer> priority=new HashMap<>();
        boolean secondary(Run row,String symptom,boolean observed){
            if(rows.size()<2)return false;
            // 同时检出优先于缺测，缺测优先于通过。每组只计算一次，保留其他版本的实际结果。
            int outcome=priority.computeIfAbsent(symptom,k->{
                int rank=0;
                for(var peer:rows){
                    if(peer.symptoms().contains(k))return 2;
                    if(!peer.passes(k))rank=1;
                }
                return rank;
            });
            return outcome==2||observed&&outcome==1&&row.passes(symptom);
        }
    }
    private record Frame(Run run,Key key,int batch,Peers peers){}
    // 同一时点的多版是并列观察。预先找出同题同遍的同批证据，避免执行顺序覆盖前一批的验证。
    private static List<Frame> frames(List<Run> rows){
        var result=new ArrayList<Frame>(rows.size());
        Map<Key,Peers> peers=new HashMap<>();
        int batch=0;
        for(int start=0;start<rows.size();){
            int end=start;
            peers.clear();
            while(end<rows.size()&&rows.get(start).at().equals(rows.get(end).at())){
                var r=rows.get(end++);
                if(r.fresh())peers.computeIfAbsent(r.key(),k->new Peers()).rows.add(r);
            }
            if(!peers.isEmpty())batch++;
            for(int i=start;i<end;i++){
                var r=rows.get(i);
                var key=r.key();
                result.add(new Frame(r,key,batch,peers.get(key)));
            }
            start=end;
        }
        return result;
    }
    static List<Group> collect(List<Run> runs){
        Map<Scope,List<Run>> scopes=new LinkedHashMap<>();
        for(var r:runs)scopes.computeIfAbsent(r.scope(),k->new ArrayList<>()).add(r);
        var result=new ArrayList<Group>();
        for(var e:scopes.entrySet()){
            var names=new LinkedHashSet<String>();
            e.getValue().stream().filter(Run::fresh).forEach(r->names.addAll(r.symptoms()));
            if(names.isEmpty())continue;
            var ordered=frames(e.getValue());
            for(String name:names)result.add(group(e.getKey(),name,ordered));
        }
        result.sort(Comparator.comparingInt(Group::affected).reversed().thenComparing(Comparator.comparingInt(Group::occurrences).reversed()));
        return result;
    }
    // 标记人工验证之后出现的新异常。仅给出复听提示，保留人工记录当时的验证版本。
    private record Topic(Scope scope,Key key,String symptom){}
    static Map<String,Map<String,String>> relapses(List<Group> groups,Map<String,Run> runs,List<IssueHistory.View> cards){
        if(cards.stream().allMatch(c->c.checks().isEmpty()))return Map.of();
        var latest=new HashMap<Topic,Run>();
        for(var group:groups)for(Step step:group.steps)if("复发".equals(step.state)){
            var r=runs.get(step.run);
            latest.put(new Topic(group.scope,r.key(),group.symptom),r);
        }
        var result=new HashMap<String,Map<String,String>>();
        for(var card:cards)for(var check:card.checks().entrySet()){
            var verified=runs.get(check.getValue());
            if(verified==null)continue;
            var later=latest.get(new Topic(verified.scope(),verified.key(),card.symptom()));
            if(later!=null&&later.later(verified))
                result.computeIfAbsent(card.id(),id->new HashMap<>()).put(check.getKey(),later.id());
        }
        return result;
    }
    private static Group group(Scope scope,String symptom,List<Frame> rows){
        List<Step> steps=new ArrayList<>();
        Set<String> affected=new HashSet<>(),judged=new HashSet<>();
        Map<Key,Track> tracks=new HashMap<>();
        boolean mutable="REVIEW_NOTE".equals(symptom);
        String first=null,last=null;
        int occurrences=0,attempts=0;
        for(Frame f:rows){
            Run r=f.run;
            boolean hit=r.symptoms().contains(symptom);
            Track t=tracks.get(f.key);
            if(!r.fresh()){
                if(t!=null||hit)steps.add(new Step(r.id(),"引用旧通话",false));
                continue;
            }
            if(r.recorded())attempts++;
            if(!mutable&&r.judged(symptom))judged.add(r.input());
            if(!hit&&!mutable&&f.peers.secondary(r,symptom,t!=null)){
                steps.add(new Step(r.id(),r.recorded()?"同批对照":"缺测",!r.recorded()));
                continue;
            }
            if(t==null&&!hit)continue;
            if(t==null){t=new Track();tracks.put(f.key,t);}
            int now=f.batch;
            if(t.batch>0&&now>t.batch+1){t.gap=true;t.verified=null;}
            t.batch=now;
            String state;
            if(hit){
                affected.add(r.input());
                if(first==null)first=r.id();
                last=r.id();occurrences++;
                state=mutable?"当前意见":t.verified!=null&&r.later(t.verified)?"复发":
                      t.failed==null?"新出现":t.gap?"间断后检出":r.later(t.failed)?"持续出现":"同批检出";
                t.failed=r;t.verified=null;
            }else if(mutable)continue;
            else if(!r.later(t.failed))state="同批对照";
            else if(r.same(t.failed)&&r.passes(symptom)){
                state="新采达标";t.verified=r;
            }else{
                // 另一类失败或资料缺失也不能作该症状已解决的证明。
                state=r.recorded()?"未能验证":"缺测";t.gap=true;t.verified=null;
            }
            steps.add(new Step(r.id(),state,t.gap));
            if(hit||"新采达标".equals(state))t.gap=false;
        }
        return new Group(scope,symptom,affected.size(),judged.size(),occurrences,attempts,first,last,steps);
    }
}
