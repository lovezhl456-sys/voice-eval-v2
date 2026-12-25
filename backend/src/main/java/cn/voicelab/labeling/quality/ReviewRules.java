package cn.voicelab.labeling.quality;

import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.text.Normalizer;
import java.util.*;
import static cn.voicelab.common.Problem.require;

// 时间存原声毫秒。独立听审只见截取后的相对位置，提交后才换回原时钟。
final class ReviewRules {
    static final Set<String> FIELDS=Set.of("BOUNDARY","TAG");
    static final Set<String> SUBJECTS=Set.of("TURN","TEXT","BOUNDARY","TAG","GAP");
    static final int TOLERANCE=120;
    record Window(String id,int version,int index,String family,int from,int stop,int to,int start,int end,String reference){}
    record Answer(String value,String text,Integer startMs,Integer endMs,String note){}
    static String normal(String s){
        return Normalizer.normalize(s,Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]","");
    }
    static String reviewer(String s){
        String clean=Problem.label(s,60,"复核人代号");
        require(!normal(clean).isEmpty(),"请使用包含字母、汉字或数字的代号");
        return clean;
    }
    static boolean sameName(String a,String b){
        return a!=null&&b!=null&&normal(a).equals(normal(b));
    }
    static Answer check(String field,Window w,Answer a,boolean first){
        require(a!=null&&a.value()!=null,"请选择独立判断");
        String v=a.value();
        String note=Objects.toString(a.note(),"").strip();
        require(note.length()<=600,"复核意见请控制在 600 字内");
        if(v.equals("UNSURE"))return new Answer(v,"",null,null,note);
        Set<String> allowed=switch(field){
            case "TURN" -> Set.of("WAIT","REPLY","STOP","CONTINUE");
            case "TEXT" -> Set.of("TEXT","NONE");
            case "GAP" -> Set.of("EMPTY","SPEECH");
            case "BOUNDARY" -> Set.of("RANGE","NONE");
            case "TAG" -> Set.of("QUESTION","NUMBER","OTHER","NONE");
            default -> Set.of();
        };
        require(allowed.contains(v),"判断与当前任务不匹配");
        if(v.equals("RANGE")||v.equals("SPEECH")){
            int max=(first?w.stop():w.to())-w.from();
            require(a.startMs()!=null&&a.endMs()!=null&&a.startMs()>=0&&a.endMs()>a.startMs()&&a.endMs()<=max,
                    "边界须位于本段试听范围内");
            return new Answer(v,"",a.startMs()+w.from(),a.endMs()+w.from(),note);
        }
        String text=v.equals("TEXT")?Problem.label(a.text(),4000,"复核原话"):"";
        if(v.equals("TEXT"))require(!normal(text).isEmpty(),"请核对实际听到的文字");
        return new Answer(v,text,null,null,note);
    }
    static boolean near(int a,int b){return Math.abs((long)a-b)<=TOLERANCE;}
    static boolean agree(Answer a,Answer b){
        return !a.value().equals("UNSURE")&&a.value().equals(b.value())&&normal(a.text()).equals(normal(b.text()))
            &&(a.startMs()==null||(near(a.startMs(),b.startMs())&&near(a.endMs(),b.endMs())));
    }
    static boolean matches(String subject,Window w,Answer a){
        if(a.value().equals("UNSURE"))return false;
        return switch(subject){
            case "TEXT" -> a.value().equals("TEXT")&&normal(a.text()).equals(normal(w.reference()));
            case "BOUNDARY" -> a.value().equals("RANGE")&&near(w.start(),a.startMs())&&near(w.end(),a.endMs());
            case "GAP" -> a.value().equals("EMPTY");
            default -> a.value().equals(w.reference());
        };
    }
    static String tag(String text){
        if(text.codePoints().anyMatch(Character::isDigit))return "NUMBER";
        if(text.contains("？")||text.contains("?"))return "QUESTION";
        return "OTHER";
    }
    static String reference(String subject,JsonNode item){
        return switch(subject){
            case "TURN" -> item.path("action").asText(switch(item.path("tail").asText()){
                case "hold" -> "WAIT";
                case "complete" -> "REPLY";
                default -> item.path("intent").asText().equals("backchannel")?"CONTINUE":"";
            });
            case "TEXT" -> item.path("text").asText();
            case "TAG" -> tag(item.path("text").asText());
            default -> "";
        };
    }
    static Window window(JsonNode doc,int pos,String subject,String group){
        var item=doc.path("items").path(pos);
        int a=item.path("startMs").asInt(),b=item.path("endMs").asInt(),duration=doc.path("durationMs").asInt();
        require(pos>=0 && a>=0 && a<b && b<=duration && b-a<=30000,"请选择原声内不超过 30 秒的片段，较长片段请先拆分");
        int from=switch(subject){
            case "TURN" -> Math.max(0,b-8000);
            case "BOUNDARY" -> Math.max(0,a-500-new Random().nextInt(501));
            default -> a;
        };
        int end=Math.min(duration,b+switch(subject){case "TURN"->3000;case "BOUNDARY"->500+new Random().nextInt(501);default->0;});
        return new Window(doc.path("id").asText(),doc.path("version").asInt(),pos,group,from,b,end,a,b,reference(subject,item));
    }
    static List<Window> gaps(JsonNode doc,String group){
        var spans=new ArrayList<int[]>();
        int duration=doc.path("durationMs").asInt();
        for(var item:doc.path("items")){
            if(!item.path("status").asText().equals("excluded"))
                spans.add(new int[]{item.path("startMs").asInt(),item.path("endMs").asInt()});
        }
        spans.sort(Comparator.comparingInt(a->a[0]));
        spans.add(new int[]{duration,duration});
        var windows=new ArrayList<Window>();
        int last=0;
        for(var span:spans){
            int right=Math.min(duration,span[0]);
            while(right-last>=100){
                int stop=right-last<=5100?right:last+5000;
                windows.add(new Window(doc.path("id").asText(),doc.path("version").asInt(),-1,group,last,stop,stop,last,stop,"EMPTY"));
                last=stop;
            }
            last=Math.max(last,span[1]);
        }
        return windows;
    }
    static boolean lowRisk(JsonNode v){
        if(v.path("status").asText().equals("excluded")||v.path("overlapMs").asInt()>0||v.path("recovered").asBoolean())return false;
        int ms=v.path("endMs").asInt()-v.path("startMs").asInt();
        if(ms<1000||ms>15000)return false;
        for(var flag:v.path("risks"))if(!Set.of("未取得转写","句尾待定").contains(flag.asText()))return false;
        return true;
    }
    static double upper(int n){return n<=0?1.0:-Math.expm1(Math.log(.05)/n);}
    static int minimum(int risk){return (int)Math.ceil(Math.log(.05)/Math.log1p(-risk/100.0));}
}
