package cn.voicelab.answers.semantics;

import cn.voicelab.answers.inspection.InspectionReviews.Rubric;
import cn.voicelab.labeling.semantic.SemanticInput.Source;
import java.util.*;
import static cn.voicelab.common.Problem.require;

/** 引用只能来自所选客户片段。听点保留段级坐标，不能把推断当成精确逐字时间。 */
public final class SemanticRules {
    private SemanticRules(){}
    public static final List<String> FIELDS=List.of("intent","subject","conditions","withdrawn","key","forbidden");
    public record Draft(String intent,String subject,String conditions,String withdrawn,String key,String forbidden,
                        boolean allowClarify,String gap,Map<String,String> quotes){
        Rubric rubric(){return new Rubric(intent,subject,conditions,withdrawn,key,allowClarify,forbidden);}
    }
    public record Anchor(int index,int fromMs,int toMs){}
    public record Checked(Draft draft,Map<String,List<Anchor>> anchors,List<String> missing){}
    public static Checked inspect(Source input,Draft draft,boolean publishing){
        require(draft!=null&&draft.quotes()!=null&&draft.quotes().keySet().equals(new HashSet<>(FIELDS)),"请核对各项原话引用");
        var values=Arrays.asList(draft.intent(),draft.subject(),draft.conditions(),draft.withdrawn(),draft.key(),draft.forbidden(),draft.gap());
        var limits=List.of(150,120,240,240,140,240,240);
        for(int n=0;n<values.size();n++){
            String text=values.get(n);
            require(text!=null&&text.length()<=limits.get(n)&&text.chars().noneMatch(Character::isISOControl),"请核对判据长度和特殊字符");
        }
        var anchors=new LinkedHashMap<String,List<Anchor>>();
        var missing=new ArrayList<String>();
        for(int i=0;i<FIELDS.size();i++){
            String field=FIELDS.get(i);
            String quote=draft.quotes().get(field);
            require(quote!=null&&quote.length()<=80,"每项原话最多 80 字");
            if(values.get(i).isBlank()){
                require(quote.isBlank(),"空白项请移除原话引用");
                if(field.equals("intent")||input.reply()&&(field.equals("subject")||field.equals("key")))missing.add(field);
                continue;
            }
            var matches=input.passages().stream().filter(p->!quote.isBlank()&&p.text().contains(quote))
                    .map(p->new Anchor(p.index(),p.startMs(),p.endMs())).toList();
            require(quote.isBlank()||!matches.isEmpty(),"引用必须逐字来自本题同一段客户原话");
            if(matches.isEmpty())missing.add(field);
            else anchors.put(field,matches);
        }
        if(publishing){
            require(missing.isEmpty(),"请补齐意图、应答对象、必要结果和每项对应的原话");
            require(draft.gap().isBlank(),"请先复听并解决证据缺口");
            require(input.reply()||draft.key().isBlank()&&!draft.allowClarify(),"本题只核对时序，不增加实答或澄清要求");
        }
        return new Checked(draft,anchors,missing);
    }
}
