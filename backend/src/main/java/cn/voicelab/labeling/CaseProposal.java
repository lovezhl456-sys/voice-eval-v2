package cn.voicelab.labeling;

import cn.voicelab.common.Json;
import cn.voicelab.library.Sample;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.labeling.LabelCases.Request;

// 单题和批量预览共用。按已确认的事件选择上下文，保留前问、间隔和用户后续发言。
final class CaseProposal {
    // 连续复核和原声选区对短换气采用相同的边界。
    static final int PHRASE_GAP_MS=600;
    private static final Map<String,String> NAMES=Map.of("REPLY","接话","STOP","停止播报","CONTINUE","继续播报",
            "WAIT","继续听","ASR","原话识别");
    private CaseProposal(){}

    static Request suggest(JsonNode doc,int index,String purpose){
        var item=doc.path("items").path(index);
        require(("timing".equals(purpose)||"text".equals(purpose))&&ReviewScope.has(item,purpose),
                "请先保存相应用途的复核结果");
        boolean text=purpose.equals("text");
        String act=text?"ASR":item.path("action").asText();
        require(NAMES.containsKey(act),"请先确认要评测的动作");
        boolean reply=act.equals("REPLY"),wait=act.equals("WAIT");
        int start=item.path("startMs").asInt(),end=item.path("endMs").asInt(),length=doc.path("durationMs").asInt();
        int point=wait?item.path("untilMs").asInt():end;
        int from=length<=120000?0:Math.max(0,start-12000);
        int last=point,next=length,continued=point;
        var preceding=new ArrayList<JsonNode>();
        for(var p:doc.path("items")){
            int a=p.path("startMs").asInt(),b=p.path("endMs").asInt();
            if(reply&&b<=start)preceding.add(p);
            if(a<end)continue;
            next=Math.min(a,next);
            last=Math.max(last,b);
            if(a<=point+480)continued=Math.max(continued,b);
        }
        // 一句内数百毫秒的换气可能被分成多段。向前找同一句的开头，避免只投递句尾。
        if(reply&&!preceding.isEmpty()){
            preceding.sort(Comparator.comparingInt((JsonNode p)->p.path("endMs").asInt()).reversed());
            int head=start;
            boolean separate=false;
            for(var p:preceding){
                if(head-p.path("endMs").asInt()>=PHRASE_GAP_MS||("REPLY".equals(p.path("action").asText())&&ReviewScope.has(p,"timing"))){
                    separate=true;break;
                }
                head=Math.min(head,p.path("startMs").asInt());
            }
            from=separate||length>120000?Math.max(0,head-180):0;
        }
        int cutoff=doc.hasNonNull("proposal")&&length-last>1000?last+400:length;
        if(reply)cutoff=Math.min(end+400,next);
        else if(length>120000)cutoff=Math.min(cutoff,continued+3000);
        int to=Math.min(Math.min(cutoff,length),from+120000);
        String title=doc.path("title").asText();
        if(title.codePointCount(0,title.length())>65)title=title.substring(0,title.offsetByCodePoints(0,65));
        title+=" · "+NAMES.get(act)+" · "+String.format(Locale.ROOT,"%.2f s",end/1000.0);
        return new Request(doc.path("version").asInt(),index,text?start:from,text?end:to,title,"","",purpose,wait?"auto":null,null,false,null);
    }

    static Request existing(int version,int index,String purpose,Sample sample,int from,int to){
        var spec=sample.spec();
        var event=Json.parse(spec.rule()).path("labelEvent");
        boolean wait="WAIT".equals(event.path("action").asText());
        boolean reply=event.path("requireReply").asBoolean();
        String mode=!wait?null:event.path("pauseOnly").asBoolean()?"pause":event.has("resumeEnd")?
                (reply?"replyConfirmed":"confirmed"):(reply?"reply":"auto");
        Integer until=wait&&event.has("resumeEnd")?from+event.path("resumeEnd").asInt():null;
        return new Request(version,index,from,to,sample.title(),spec.expected(),spec.instruction(),purpose,mode,until,event.path("captureReply").asBoolean(),
                event.path("captureReply").asBoolean()?event.path("finishPending").asBoolean():null);
    }
}
