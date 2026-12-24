package cn.voicelab.library;

import cn.voicelab.common.Json;
import java.nio.charset.StandardCharsets;
import java.util.*;

// 只列出验证过的中文八题。原题号、指纹和顺序独立于原有 120 题。
final class ChineseBench {
    private static final List<String> NUMBERS=List.of("easy-00101","easy-00401","hum-00001",
            "soul-00156","soul-00594","vcb-01373","vcb-08104","fc-00297");
    private static final String DIGEST="1c4acac372b50fdb29a8015523d4ac23acd75a6e04f6593e5a63ff2919077f72";
    private ChineseBench() {}

    private static String number(Sample s){
        if(!"BENCH".equals(s.source()) || !s.spec().rule().contains("\"cn_number\""))return "";
        return Json.parse(s.spec().rule()).path("cn_number").asText();
    }

    // 精简用例列表只传标题和音频引用。保留中文原题号供检索，不传参考答案。
    static Sample listed(Sample s){
        String code=number(s);
        if(code.isBlank()||s.title().contains(code))return s;
        return new Sample(s.id(),code+" · "+s.title(),s.mode(),s.fingerprint(),s.spec(),s.source(),s.originalNo());
    }

    static Optional<Suites.Group> preset(List<Sample> samples){
        Map<String,Sample> byNumber=new HashMap<>();
        for(var sample:samples){
            String number=number(sample);
            if(NUMBERS.contains(number) && byNumber.put(number,sample)!=null)return Optional.empty();
        }
        if(byNumber.size()!=NUMBERS.size())return Optional.empty();
        var ordered=NUMBERS.stream().map(byNumber::get).toList();
        String text=String.join("\n",ordered.stream().map(Sample::fingerprint).toList());
        if(!DIGEST.equals(Json.hash(text.getBytes(StandardCharsets.UTF_8))))return Optional.empty();
        return Optional.of(new Suites.Group("cn8","中文五套",ordered.stream().map(Sample::id).toList(),"BENCH",false,1));
    }
}
