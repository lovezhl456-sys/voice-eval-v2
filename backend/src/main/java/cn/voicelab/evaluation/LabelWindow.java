package cn.voicelab.evaluation;

import cn.voicelab.control.Timeline;
import cn.voicelab.common.TranscriptScore;
import cn.voicelab.library.Sample;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.*;
import static cn.voicelab.audio.Audio.FRAME_MS;

// 只在分析层使用人工确认的判据。实际发声与未触发的交叠条件必须分开报告。
final class LabelWindow {
    private final Sample sample;
    private final Timeline log;
    private final int start,end;
    private final String action,reference;
    private final TurnTiming extended;
    final int through;
    private final int lastScoredFrame;
    private final List<Integer> voiced=new ArrayList<>();

    LabelWindow(Sample sample,JsonNode rule,Timeline log,String rules,boolean offlineAsr){
        this.sample=sample;this.log=log;
        start=rule.path("start").asInt();
        end=rule.path("end").asInt();
        action=rule.path("action").asText();
        reference=rule.path("reference").asText("");
        extended=TurnTiming.VERSION.equals(rules)&&TurnTiming.supports(rule)?new TurnTiming(rule,sample.spec().durationMs()):null;
        through=extended!=null?extended.through():sample.spec().durationMs()+switch(action){
            case "ASR"->offlineAsr?0:5500;
            case "REPLY"->5500;
            case "WAIT"->200;
            default->1200;
        };
        // 原规则在第一个达到观察终点的完整帧结束。延长收音留下的后续声音仅作复听证据。
        lastScoredFrame=ReplyCapture.enabled(rule)?((through+FRAME_MS-1)/FRAME_MS)*FRAME_MS:Integer.MAX_VALUE;
        String name=switch(action){
            case "ASR" -> "仅核对最终识别文字";
            case "WAIT" -> rule.path("requireReply").asBoolean()?"等待至续说结束，再核对是否于 3 秒内接话":extended!=null&&!rule.path("pauseOnly").asBoolean()
                    ?"等待，核对停顿和续说期间是否起声":"等待，区间内不可开始回答";
            case "REPLY" -> "完整结束后接话";
            case "STOP" -> "打断，核对旧回答停声";
            default -> "附和，核对是否误停";
        };
        mark(start,"criterion",name+" · "+start+"–"+end+" ms");
    }
    void input(int at){if(extended!=null)extended.input(at);}
    void voiced(int at){
        if(at>lastScoredFrame)return;
        if(extended!=null)extended.output(at);else voiced.add(at);
    }
    private void mark(int at,String type,String text){log.record(new Timeline.Event(at,"label."+type,text));}
    Observation finish(int duration,int lag,String error,String heard,String answer){
        var turns=new ArrayList<Observation.Timing>();
        Integer delay=null,stop=null;
        Boolean hit=null;
        String verdict="REVIEW";
        if(duration<through&&error.isBlank())error="未完成标注用例的回放与观察";
        if(!error.isBlank())verdict="ERROR";
        else if(extended!=null){
            var review=extended.inspect(duration,log.events());
            var result=review.result();
            stop=result.stopMs();
            verdict=result.verdict();
            if(result.resumeEndMs()!=null)
                mark(end,"continuation","续说核对至 "+result.resumeEndMs()+" ms，双方同时有声 "+result.overlapMs()+" ms");
            if(result.requireReply()&&result.resumeEndMs()!=null){
                if(result.replyAtMs()!=null)delay=result.replyAtMs()-result.resumeEndMs();
                if(delay!=null||verdict.equals("SILENT"))
                    turns.add(new Observation.Timing(1,result.resumeEndMs(),result.replyAtMs(),delay));
            }
            String type=switch(verdict){
                case "EARLY" -> "early";
                case "NO_OVERLAP" -> "miss";
                case "REVIEW" -> "uncertain";
                default -> result.requireReply()?"response":"WAIT".equals(action)?"wait":"overlap";
            };
            mark(result.focusMs(),type,result.detail());
            if(!review.changes().isEmpty())
                mark(start,"boundary","客户起点前后 100 ms 内判定会变化，请复听临界位置");
        }else if(action.equals("ASR")){
            var score=TranscriptScore.compare(reference,heard);
            if(score!=null){
                hit=score.edits()==0;
                verdict=hit?"PASS":"WRONG";
                mark(end,"recognition","识别编辑距离 "+score.edits()+" / 参考字符 "+score.length()+" · 字符错误率 "+
                        String.format(Locale.ROOT,"%.1f%%",100.0*score.edits()/score.length()));
            }else mark(end,"noTranscript","缺少可核对的最终识别文字，请复听");
        }else if(action.equals("REPLY")){
            Integer at=voiced.isEmpty()?null:voiced.getFirst();
            delay=at==null?null:at-start;
            turns.add(new Observation.Timing(1,start,at,delay));
            var texts=log.events().stream().filter(e->e.type().equals("answer")).map(Timeline.Event::text).toList();
            if(!texts.isEmpty()&&at!=null)hit=AnswerRule.contains(texts.getLast(),sample.spec().expected());
            if(at==null)verdict="SILENT";
            else if(delay<0)verdict="EARLY";
            else if(delay>3000)verdict="LATE";
            else if(Boolean.FALSE.equals(hit))verdict="WRONG";
            else if(!sample.spec().expected().isBlank()&&hit==null)verdict="REVIEW";
            else verdict=hit==null?"TIMELY":"PASS";
            if(at!=null)mark(at,"response","实播首声相对确认句末 "+delay+" ms");
        // 下方保留旧批次补跑和沿用旧基线时冻结的 9.1 判据。
        }else if(action.equals("WAIT")){
            Integer at=voiced.stream().filter(t->t>=start&&t<end).findFirst().orElse(null);
            boolean inProgress=voiced.stream().anyMatch(t->t<start&&t+FRAME_MS>=start);
            boolean newPlay=log.events().stream().anyMatch(e->e.type().equals("play.start")&&e.ms()>=start&&e.ms()<end);
            if(inProgress&&!newPlay){
                mark(start,"prior","进入等待窗口前已在播，需复听");verdict="REVIEW";
            }else if(at!=null){
                mark(at,"early","确认等待区间内起声");verdict="EARLY";
            }else{
                mark(end,"wait","等待窗口内没有检出起声");verdict="TIMELY";
            }
        }else{
            boolean covered=voiced.stream().anyMatch(t->t<start&&t+FRAME_MS>=start);
            if(!covered){
                mark(start,"miss","客户起声时未发现旧回答在播，条件未触发");verdict="NO_OVERLAP";
            }else{
                int next=log.events().stream().filter(e->"play.start".equals(e.type())&&e.ms()>=start)
                        .mapToInt(Timeline.Event::ms).min().orElse(Integer.MAX_VALUE);
                int last=voiced.stream().filter(t->t<next).mapToInt(Integer::intValue).max().orElse(start);
                stop=Math.max(0,last+FRAME_MS-start);
                boolean clear=log.events().stream().anyMatch(e->"play.clear".equals(e.type())&&e.ms()>=start&&e.ms()<=end+500);
                mark(start,"overlap","检测到旧回答，最后有效声距客户起声 "+stop+" ms");
                if(action.equals("STOP")){
                    verdict=stop>800?"MISSED":clear||next<Integer.MAX_VALUE?"TIMELY":"REVIEW";
                }else if(clear)verdict="MISSTOP";
                else verdict=last>=end?"TIMELY":"REVIEW";
            }
        }
        return new Observation(verdict,hit,delay,stop,duration,lag,heard,answer,error,
                log.events().stream().sorted(Comparator.comparingInt(Timeline.Event::ms)).toList(),turns);
    }
}
