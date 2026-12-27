package cn.voicelab.labeling;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 用首次写入的机器段复盘复核顺序。先产生位置，再读取已确认动作作参照。 */
@Service
public class MomentComparison {
    private static final int WINDOW=120;
    public record Match(String id,int version,int previous,int position,String action,int candidates,
                        Integer interaction,Integer first,String initialAction,boolean close,String notice){}
    private final Labels labels;
    private final AudioStore audio;
    private final JdbcTemplate db;
    public MomentComparison(Labels labels,AudioStore audio,JdbcTemplate db){
        this.labels=labels;this.audio=audio;this.db=db;
    }
    public List<Match> compare(List<LabelTasks.Entry> entries){
        require(entries!=null&&!entries.isEmpty()&&entries.size()<=200,"请选择 1 至 200 份录音");
        var seen=new HashSet<String>();
        var result=new ArrayList<Match>();
        for(var entry:entries){
            require(entry!=null&&entry.id()!=null&&seen.add(entry.id()),"请移除重复或缺失的标注");
            try{result.addAll(read(entry));}
            catch(Problem e){result.add(new Match(entry.id(),entry.version(),0,-1,"",0,null,null,"",false,e.getMessage()));}
        }
        return result;
    }
    private List<Match> read(LabelTasks.Entry e){
        var doc=labels.get(e.id(),0,false);
        require(e.version()==doc.path("version").asInt(),"标注版本已变，请刷新");
        require(!doc.path("allowed").asBoolean()&&Set.of("evaluation","dev","holdout").contains(doc.path("split").asText()),"仅核对评测标注");
        var versions=db.queryForList("""
            SELECT output_version FROM vl_label_task WHERE id=? AND annotation_id=? AND state='COMPLETED'
              AND output_version IS NOT NULL AND output_version<?
            """,Integer.class,doc.path("proposal").asText(),e.id(),e.version());
        require(!versions.isEmpty(),"没有同轨原始预标版本");
        int previous=versions.getFirst();
        var before=labels.get(e.id(),previous,false);
        require(before.path("track").equals(doc.path("track")),"原声音轨已更换");
        var items=before.path("items");
        for(var v:items)require(v.path("machine").asBoolean(),"原始版本包含修订，未参与定位对照");
        var audioTrack=Audio.annotationTrack(audio.file(before.path("track").asText()));
        require(before.path("durationMs").asInt()==audioTrack.length/16,"原始录音时长不符");
        var base=TurnGuide.find(items,new SignalEdges(audioTrack));
        var first=TurnGuide.order(items,base,"FIRST");
        var result=new ArrayList<Match>();
        for(int i=0;i<doc.path("items").size();i++){
            var target=doc.path("items").get(i);
            if(!ReviewScope.has(target,"timing"))continue;
            String action=target.path("action").asText(),top=base.isEmpty()?"":base.getFirst().action();
            int a=target.path("startMs").asInt(),b=target.path("endMs").asInt(),c=target.path("untilMs").asInt();
            var initial=rank(base,action,a,b,c);
            result.add(new Match(e.id(),e.version(),previous,i,action,base.size(),initial,rank(first,action,a,b,c),top,
                    action.equals(top)&&Integer.valueOf(1).equals(initial),""));
        }
        require(!result.isEmpty(),"缺少确认时序，无法对照");
        return result;
    }
    private static Integer rank(List<TurnGuide.Option> opts,String action,int a,int b,int until){
        for(int i=0;i<opts.size();i++){
            var p=opts.get(i);
            if(p.kind().equals("UNMARKED")||p.kind().equals("GAP")!=action.equals("WAIT"))continue;
            if(Math.abs(p.endMs()-b)>WINDOW)continue;
            if(action.equals("WAIT")&&(p.untilMs()==null||Math.abs(p.untilMs()-until)>WINDOW))continue;
            if(Set.of("STOP","CONTINUE").contains(action)&&Math.abs(p.startMs()-a)>WINDOW)continue;
            return i+1;
        }
        return null;
    }
}
