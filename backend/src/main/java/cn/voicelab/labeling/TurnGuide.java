package cn.voicelab.labeling;

import cn.voicelab.audio.*;
import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;

// 连续复核每次只核准一份录音中的一个事件。分析只读已有候选和客户原声，不读取原题类型、答案或报告。
@Service
public class TurnGuide {
    public record Option(int index,String action,String kind,int startMs,int endMs,Integer untilMs,
                         int originalStart,int originalEnd,Integer originalUntil,String cue,String text,String nearby,
                         Double score,Integer overlap,boolean separate){}
    public record Screen(String id,int version,String title,String batch,int durationMs,String track,String other,
                         String notice,int total,List<Option> options){}
    public record Confirm(int version,int option,int index,String action,int startMs,int endMs,
                          Integer untilMs,String tail,String reviewBy,String notes,boolean confirmed,String focus){}
    private static final int LONG_GAP=2300;
    private record Rank(int priority,Option value){}
    private final Labels labels;
    private final AudioStore audio;
    private final JdbcTemplate db;
    public TurnGuide(Labels labels,AudioStore audio,JdbcTemplate db){
        this.labels=labels;this.audio=audio;this.db=db;
    }
    private static String excerpt(JsonNode item){
        String s=item.path("text").asText("");
        return s.codePointCount(0,s.length())<=130?s:s.substring(0,s.offsetByCodePoints(0,130))+"…";
    }
    private static Double score(JsonNode v,String name){return v.path(name).isNumber()?v.get(name).doubleValue():null;}
    private static int previous(JsonNode items,int i){return i>0?items.path(i-1).path("endMs").asInt():-1;}
    private static int next(JsonNode items,int i){return items.path(i+1).path("startMs").asInt(-1);}

    // 与转题保留前文的边界一致。短换气只补充语义上下文，确认点仍落在当前片段。
    private static boolean reply(JsonNode items,int i,String text,int duration,Double score){
        if(TurnContext.unfinished(text))return false;
        if(TurnCue.canProposeReply(text,duration,score))return true;
        if(i==0||text.isBlank())return false;
        var left=items.get(i-1);
        int gap=items.get(i).path("startMs").asInt()-left.path("endMs").asInt();
        if(gap<0||gap>=CaseProposal.PHRASE_GAP_MS||!left.path("machine").asBoolean()||left.path("overlapMs").asInt()>0
                ||left.has("cue")||left.path("recovered").asBoolean())return false;
        String prefix=left.path("text").asText("");
        if(prefix.isBlank()||prefix.endsWith("？")||prefix.endsWith("?"))return false;
        int length=duration+left.path("endMs").asInt()-left.path("startMs").asInt();
        return TurnCue.canProposeReply(prefix+text,length,score);
    }

    static List<Option> find(JsonNode items,SignalEdges signal){
        var choices=new ArrayList<Rank>();
        int longGaps=0;
        boolean ordered=true;
        for(var item:items)if(!item.path("machine").asBoolean())ordered=false;
        for(int i=1;i<items.size();i++){
            int gap=items.path(i).path("startMs").asInt()-previous(items,i);
            if(gap>=LONG_GAP)longGaps++;
            if(gap<0)ordered=false;
        }
        for(int i=0;i<items.size();i++){
            JsonNode item=items.get(i);
            if(!item.path("machine").asBoolean()||!"pending".equals(item.path("status").asText()))continue;
            int a=item.path("startMs").asInt(),b=item.path("endMs").asInt();
            int before=previous(items,i),after=next(items,i);
            int start=signal.start(a,before,b),end=signal.end(b,start,after);
            int lead=item.path("leadMs").asInt(-1);
            // 识别器从更早的位置补回了开头时，试听也要覆盖它，且不能跨进前一句。
            if(lead>=0&&lead<a&&lead>=before&&a-lead<=2000)start=Math.min(start,lead);
            String text=excerpt(item),full=item.path("text").asText("");
            // 只给出额外的试听位置。不把未标的声音自动认作客户、附和或一句新的指令。
            var extra=ordered?signal.unmarked(b,after):null;
            if(extra!=null)
                choices.add(new Rank(110,new Option(i,"","UNMARKED",extra.start(),extra.end(),null,
                        extra.start(),extra.end(),null,"","",text,null,null,true)));
            String hint=TurnCue.suggest(Labels.normal(full),b-a,full);
            Integer overlap=item.path("overlapMs").isNumber()?item.get("overlapMs").intValue():null;
            boolean joint=overlap!=null&&overlap>0;
            boolean delayed=before>=0&&a-before>=LONG_GAP;
            boolean separate=after<0||after-b>=LONG_GAP;
            Double score=score(item,"endScore");
            // 有对侧轨而未检出重叠时，不能仅凭间隔长就预填停播或续播。
            boolean context=joint||overlap==null&&delayed&&longGaps==1;
            if(context&&hint.isEmpty())hint=TurnContext.extraCue(full,b-a);
            String action="",kind="UNCERTAIN";
            int priority=0;
            if(item.path("recovered").asBoolean()){
                kind="RECOVERED";priority=90;hint="";start=a;end=b;
            }else if(!hint.isEmpty()){
                // 单独一句可能是独立答复，只有前文或双轨支持时才预填插话动作。
                kind=context?"CUE":delayed&&longGaps>1?"MULTIPLE":"ISOLATED";
                action=context?hint:"";
                priority=joint?105:delayed?100:42;
            }else if(joint||delayed){
                kind=joint?"OVERLAP":"LATER";priority=joint?82:76;
            }else if(extra==null&&separate&&longGaps==0&&reply(items,i,full,b-a,score)){
                kind="ENDING";action="REPLY";priority=45;
            }else if(separate)priority=25;
            choices.add(new Rank(priority,new Option(i,action,kind,start,end,null,a,b,null,hint,text,
                    i>0?excerpt(items.get(i-1)):"",score,overlap,false)));
            for(var p:item.path("pauses")){
                int x=p.path("start").asInt(),y=p.path("end").asInt();
                int span=y-x;
                if(span<220||x<=a||x>b)continue;
                boolean inner=x<b;
                if(!inner&&(after<0||Math.abs(after-y)>40))continue;
                // 句中弱尾音容易被底噪淹没。向前收紧停顿起点时保留余量，过早计时会放大抢答。
                int stop=Math.max(x-60,signal.end(x,start,y));
                int resume=signal.start(y,x,inner?b:items.get(i+1).path("endMs").asInt());
                if(stop+20>resume||stop<=start){stop=x;resume=y;}
                Double halt=score(p,"score");
                // 中等长度的停顿提供听点，连着两段声音也可能是两句话，保留判断空间。
                // 缩短到半秒以内时只处理缺少宾语的问句前半段，且排除明显的新一轮开头。
                int rounded=(int)Math.round((double)span/Audio.FRAME_MS)*Audio.FRAME_MS;
                String suffix=inner?"":items.get(i+1).path("text").asText("");
                boolean question=!inner&&span<CaseProposal.PHRASE_GAP_MS&&
                        (rounded>=500&&TurnCue.questionFragment(full,suffix)||span>=320&&TurnContext.questionLead(full,suffix));
                boolean plausible=span>=CaseProposal.PHRASE_GAP_MS&&span<LONG_GAP||question;
                int rank=(plausible?60:22)+Math.min(12,span/120);
                if(halt!=null&&halt<=.24)rank+=4;
                if(joint)rank-=20;
                choices.add(new Rank(rank,new Option(i,plausible?"WAIT":"","GAP",start,stop,resume,
                        a,x,y,"",text,inner?"":excerpt(items.get(i+1)),halt,overlap,inner)));
            }
        }
        return choices.stream().sorted(Comparator.comparingInt(Rank::priority).reversed()).map(Rank::value).toList();
    }

    // 首问复核优先展示首个长间隔之前的句末和停顿，不替用户选择动作。
    // 对练、附和与打断仍按原始优先级，保存时从相同目标重新计算候选。
    static List<Option> order(JsonNode items,List<Option> base,String focus){
        if(!first(focus))return base;
        for(int i=0;i+1<items.size();i++){
            int end=items.get(i).path("endMs").asInt();
            if(next(items,i)-end<LONG_GAP)continue;
            var out=new ArrayList<Option>(base.size());
            final int idx=i;
            base.stream().filter(o->o.index()==idx&&!Set.of("GAP","UNMARKED").contains(o.kind())).findFirst().ifPresent(out::add);
            base.stream().filter(o->o.index()==idx&&o.kind().equals("GAP")&&o.originalEnd()==end).findFirst().ifPresent(out::add);
            var front=List.copyOf(out);
            for(var option:base)if(!front.contains(option))out.add(option);
            return out;
        }
        return base;
    }
    private static boolean first(String focus){
        require(focus==null||focus.isEmpty()||Set.of("INTERACTION","FIRST").contains(focus),"请选择首问或互动复核");
        return "FIRST".equals(focus);
    }
    public Screen screen(String id,int version,String focus){
        var doc=labels.get(id,0,false);
        if(doc.path("version").asInt()!=version)throw new Problem(409,"标注已有新版本，请回标注库重选");
        return review(doc,focus);
    }
    private Screen review(ObjectNode d,String focus){
        first(focus);
        var items=d.path("items");
        String notice="";
        if(d.path("allowed").asBoolean()||!Set.of("evaluation","dev","holdout").contains(d.path("split").asText()))
            notice="训练材料请进入逐段标注，不参与时序转题";
        else if(items.isEmpty())notice="尚无机器片段，请先预标或进入逐段标注";
        else for(var item:items){
            if(ReviewScope.has(item,"timing")){notice="已有时序确认，可直接批量转用例。追加或修改请到逐段标注";break;}
        }
        String track=d.path("track").asText(),other=d.path("other").asText("");
        int duration=d.path("durationMs").asInt();
        List<Option> choices=List.of();
        if(notice.isEmpty()){
            short[] pcm=Audio.annotationTrack(audio.file(track));
            require(pcm.length/16==duration,"录音与标注时长不匹配，请核对来源");
            choices=order(items,find(items,new SignalEdges(pcm)),focus);
            if(choices.isEmpty())notice="没有待核机器片段，请进入逐段标注";
        }
        return new Screen(d.path("id").asText(),d.path("version").asInt(),d.path("title").asText(),d.path("batch").asText(),
                duration,notice.isEmpty()?track:"",notice.isEmpty()?other:"",notice,choices.size(),
                choices.subList(0,Math.min(200,choices.size())));
    }
    @Transactional
    public Object confirm(String id,Confirm cmd){
        require(cmd!=null&&cmd.confirmed(),"请复听并明确确认本条时序");
        var doc=labels.get(id,0,true);
        if(doc.path("version").asInt()!=cmd.version())throw new Problem(409,"标注已更新，未覆盖新版本");
        var guide=review(doc,cmd.focus());
        require(guide.notice().isEmpty()&&cmd.option()>=0&&cmd.option()<guide.options().size(),"请重新核对该录音的时序候选");
        var opt=guide.options().get(cmd.option());
        require(opt.index()==cmd.index(),"候选已改变，请刷新后再核对");
        ReviewScope.clearForUse(db,id,cmd.version(),cmd.index(),"TURN");
        require(Set.of("manual","assisted","reference").contains(Objects.toString(cmd.reviewBy(),"")),"请说明时序核对依据");
        String action=Objects.toString(cmd.action(),"");
        boolean wait=action.equals("WAIT"),continued=action.equals("CONTINUE");
        require(Set.of("REPLY","STOP","CONTINUE","WAIT").contains(action),"请选择时序动作");
        require(wait?cmd.untilMs()!=null:cmd.untilMs()==null,"仅等待事件需要续说起点");
        require(continued?"none".equals(cmd.tail()):wait?"hold".equals(cmd.tail()):
                Set.of("complete","hold").contains(Objects.toString(cmd.tail(),"")),"请检查动作与句尾");
        require(!"REPLY".equals(action)||"complete".equals(cmd.tail()),"接话需核对已说完的位置");
        require(cmd.startMs()<opt.originalEnd()&&cmd.endMs()>opt.originalStart(),"时序须与本片段相交。其他位置请逐段标注");
        var current=doc.path("items").get(opt.index());
        boolean unmarked=opt.kind().equals("UNMARKED");
        if(unmarked){
            for(var item:doc.path("items"))
                require(cmd.endMs()<=item.path("startMs").asInt()||cmd.startMs()>=item.path("endMs").asInt(),
                        "新确认的位置与已有片段重叠，请先到逐段标注核对");
        }
        var words=new ArrayList<Labels.Word>();
        if(!opt.separate())for(var w:current.path("words")){
            if(w.path("start").isInt()&&w.path("end").isInt()&&w.get("start").asInt()>=cmd.startMs()&&w.get("end").asInt()<=cmd.endMs())
                words.add(new Labels.Word(w.path("word").asText(),w.get("start").asInt(),w.get("end").asInt()));
        }
        var segment=new Labels.Segment(cmd.startMs(),cmd.endMs(),opt.separate()?"":current.path("text").asText(""),
                continued?"backchannel":"turn",cmd.tail(),Objects.toString(cmd.notes(),""),"timing",words);
        int index=opt.separate()?doc.path("items").size():opt.index();
        return labels.edit(id,new Labels.Edit(cmd.version(),index,segment,null,action,cmd.untilMs(),
                unmarked?null:current.path("suggestion").asText(null),
                unmarked?null:current.path("suggestionIndex").asInt(),cmd.reviewBy()));
    }
}
