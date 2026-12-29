package cn.voicelab.replay.compare;

import cn.voicelab.replay.engine.Trial;
import cn.voicelab.replay.model.Scene;
import java.util.*;
import static cn.voicelab.replay.engine.Trial.*;

/** 逐层查找首差，不用相同终值代替中间状态，也不把输入变化归因到程序。帧号与样点均从 0 起算。 */
public record TrialDiff(String relation,boolean comparable,String verdict,List<String> reasons,
                        Delta input,Delta operation,Delta state,Delta write,Delta pcm,Delta result,
                        List<Integer> frames,Double lagDeltaMs) {
    public record Delta(int frame,Integer leftStep,Integer rightStep,Integer sample,String field,String left,String right){}
    private static final List<String> FIELDS=List.of("pending","inFlight","written","cleared","enqueued","padding");
    public static TrialDiff between(Scene left,Trial a,String leftBuild,Scene right,Trial b,String rightBuild){
        var x=a.detail();var y=b.detail();
        boolean same=x.plan().inputHash().equals(y.plan().inputHash());
        boolean real=x.transport()!=null||y.transport()!=null;
        String relation=!left.rules().equals(right.rules())?"RULES":!same?"VARIANT":real?"CLOCK":leftBuild.equals(rightBuild)?"REPEAT":"BUILD";
        var gaps=new ArrayList<String>();
        if(!left.rules().equals(right.rules()))gaps.add("规则版本不同");
        if(!left.stop().equals(right.stop())||left.cueMs()!=right.cueMs()||left.frames()!=right.frames())gaps.add("观察窗不同");
        if(left.protocol()!=right.protocol())gaps.add("接入方式不同，仅核对公共媒体操作及 PCM");
        if(!x.summary().scope().equals(y.summary().scope()))gaps.add("证据范围不同");
        if(!full(x)||!full(y))gaps.add("缺少完整过程，只比较已有记录");
        if((x.transport()==null)!=(y.transport()==null))gaps.add("真实与虚拟时钟只核收包次序和媒体结果，不比较调度性能");
        var changed=new TreeSet<Integer>();
        Delta input=input(x,y,changed);
        var rows=x.steps();var other=y.steps();
        Delta op=null,state=null,write=null;
        for(int i=0;i<Math.max(rows.size(),other.size());i++){
            Step l=at(rows,i),r=at(other,i);
            if(l==null||r==null||l.frame()!=r.frame()||l.phase()!=r.phase()||!l.action().equals(r.action())||
                    l.generation()!=r.generation()||l.turn()!=r.turn()||!l.shares().equals(r.shares())||l.accepted()!=r.accepted()){
                int frame=earlier(l,r);changed.add(frame);
                if(op==null)op=new Delta(frame,seq(l),seq(r),null,"action",describe(l),describe(r));
            }
            Delta d=balance(l,r);
            if(d!=null){changed.add(d.frame);if(state==null)state=d;}
        }
        var lWritten=rows.stream().filter(s->s.action().equals("WRITE")).toList();
        var rWritten=other.stream().filter(s->s.action().equals("WRITE")).toList();
        for(int i=0;i<Math.max(lWritten.size(),rWritten.size());i++){
            var d=balance(at(lWritten,i),at(rWritten,i));
            if(d!=null){changed.add(d.frame);if(write==null)write=d;}
        }
        Delta pcm=null;
        short[] p=a.assistant(),q=b.assistant();
        for(int i=0;i<Math.max(p.length,q.length);i++){
            if(i<p.length&&i<q.length&&p[i]==q[i])continue;
            int f=i/320;changed.add(f);
            if(pcm==null)pcm=new Delta(f,seq(at(lWritten,f)),seq(at(rWritten,f)),i,"pcm",i<p.length?""+p[i]:"—",i<q.length?""+q[i]:"—");
        }
        Delta end=finalDifference(x,y);
        if(end!=null)changed.add(end.frame);
        boolean distinct=input!=null||op!=null||state!=null||pcm!=null||end!=null;
        String verdict=!gaps.isEmpty()?"PARTIAL":!same?"CHANGED":real?"MEASURED":
                distinct||!y.checks().isEmpty()?"FAILED":"PASSED";
        Double delta=x.transport()!=null&&y.transport()!=null&&x.observation()!=null&&y.observation()!=null?
                (double)(y.observation().lagMs()-x.observation().lagMs()):null;
        boolean comparable=gaps.isEmpty()&&same;
        if(real&&comparable)gaps.add("两次真实调度仅按集合中明确的断言判定性能，轨迹差异独立列示");
        return new TrialDiff(relation,comparable,verdict,List.copyOf(gaps),input,op,state,write,pcm,end,List.copyOf(changed),delta);
    }
    public static boolean full(Detail d){
        return d.version()==1&&d.summary().version()==1&&("PROTOCOL".equals(d.summary().scope())||
                "QUEUE".equals(d.summary().scope()))&&d.summary().omitted()==0&&d.snapshot()!=null;
    }
    private static Delta input(Detail l,Detail r,Set<Integer> changed){
        Delta first=null;
        for(int i=0;i<Math.max(l.received().size(),r.received().size());i++){
            Ingress a=at(l.received(),i),b=at(r.received(),i);
            if(a!=null&&b!=null&&a.event().numbered(1).equals(b.event().numbered(1))&&a.accepted()==b.accepted())continue;
            int f=Math.min(a==null?Integer.MAX_VALUE:a.frame(),b==null?Integer.MAX_VALUE:b.frame());changed.add(f);
            if(first==null)first=new Delta(f,step(l,a),step(r,b),null,"input",describe(a),describe(b));
        }
        return first;
    }
    private static Integer step(Detail d,Ingress a){
        if(a==null)return null;
        for(var s:d.steps())if(s.sourceSeq()==a.seq())return s.seq();
        return null;
    }
    private static String describe(Ingress e){
        if(e==null)return "—";
        var a=e.event();
        return a.kind().name()+" · "+a.frame()*20+" ms · "+a.phase()+" · "+a.generation()+" · "+a.samples()+
                (a.packet()?" · "+cn.voicelab.common.Json.digest(a.signal()).substring(0,8):"");
    }
    private static String describe(Step s){
        return s==null?"—":s.action()+" · "+s.phase()+" · "+s.frame()*20+" ms · "+s.generation()+
                (s.shares().isEmpty()?"":" · "+s.shares().stream().limit(4).map(p->p.generation()+"/"+p.samples()).toList());
    }
    private static <T>T at(List<T> rows,int i){return i<rows.size()?rows.get(i):null;}
    private static Integer seq(Step s){return s==null?null:s.seq();}
    private static int earlier(Step l,Step r){return l==null?r.frame():r==null?l.frame():Math.min(l.frame(),r.frame());}
    private static long[] values(Step s){
        var b=s.balance();
        return new long[]{b.pending(),b.inFlight(),b.written(),b.cleared(),b.enqueued(),s.padding()};
    }
    private static Delta balance(Step l,Step r){
        if(l==null||r==null)return new Delta(earlier(l,r),seq(l),seq(r),null,"coverage",describe(l),describe(r));
        if(l.balance().equals(r.balance())&&l.padding()==r.padding())return null;
        long[] a=values(l),b=values(r);
        for(int i=0;i<a.length;i++)if(a[i]!=b[i])
            return new Delta(earlier(l,r),l.seq(),r.seq(),null,FIELDS.get(i),""+a[i],""+b[i]);
        return null;
    }
    private static Delta finalDifference(Detail left,Detail right){
        var l=left.summary();var r=right.summary();
        var names=List.of("cause","endMs","verdict","firstMs","total","padding","failure","snapshot");
        Object[] a={l.cause(),l.endMs(),l.verdict(),l.firstMs(),l.total(),l.padding(),left.failure(),l.resultHash()};
        Object[] b={r.cause(),r.endMs(),r.verdict(),r.firstMs(),r.total(),r.padding(),right.failure(),r.resultHash()};
        for(int i=0;i<names.size();i++)if(!Objects.equals(a[i],b[i]))
            return new Delta(Math.max(0,Math.min(l.frames(),r.frames())-1),l.operations(),r.operations(),null,
                    names.get(i),Objects.toString(a[i],"—"),Objects.toString(b[i],"—"));
        return null;
    }
}
