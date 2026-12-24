package cn.voicelab.evaluation;

import cn.voicelab.common.Json;
import cn.voicelab.library.Sample;
import com.fasterxml.jackson.databind.JsonNode;
import java.text.Normalizer;
import java.util.*;
import java.util.regex.Pattern;

final class AnswerRule {
    private static final List<String> DIGITS=List.of("zero","one","two","three","four","five","six","seven","eight","nine");
    private static final Pattern NUMBER=Pattern.compile("\\b("+String.join("|",DIGITS)+"|oh)\\b");

    private static String norm(String text) {
        return Normalizer.normalize(text,Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]","");
    }

    private static String field(String text, String name) {
        String lower=text.toLowerCase(Locale.ROOT);
        if(name.equals("emails"))
            return lower.replaceAll("\\s+at\\s+","@").replace(" dot ", ".")
                    .replaceAll("\\s","").replaceAll("[.,!?。]+$","");
        if(Set.of("codes","phones","dates","times").contains(name))
            lower=NUMBER.matcher(lower).replaceAll(m->m.group().equals("oh")?"0":String.valueOf(DIGITS.indexOf(m.group())));
        return norm(lower);
    }

    static Boolean contains(String text,String expected){
        String value=norm(expected);
        return text==null||text.isBlank()||value.isEmpty()?null:norm(text).contains(value);
    }
    static Boolean check(Sample sample, JsonNode metadata, String text) {
        if(text.isBlank())return null;
        if(!"BENCH".equals(sample.source())) {
            String expected=norm(sample.spec().expected());
            return expected.isBlank()?null:norm(text).contains(expected);
        }
        var rule=metadata.path("rule");
        String answer=rule.path("answer").asText();
        return switch(rule.path("type").asText()){
            case "field" -> {
                String kind=rule.path("field").asText();
                yield field(text,kind).equals(field(answer,kind));
            }
            case "route" -> norm(text).equals(norm(answer));
            case "tools" -> {
                String value=norm(text);
                boolean accepted=value.equals(norm(answer)) || value.equals(norm(rule.path("index").asText()))
                        || value.equals(norm(rule.path("word").asText()));
                for(var item:rule.path("accepted"))accepted |= item.asText().equals(value);
                yield accepted && !value.isBlank();
            }
            default -> null;
        };
    }
}
