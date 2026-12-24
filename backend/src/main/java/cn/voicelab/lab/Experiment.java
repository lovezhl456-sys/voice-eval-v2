package cn.voicelab.lab;

import java.math.BigDecimal;
import java.util.*;

public final class Experiment {
    private Experiment(){}
    public record Input(String kind,String title,int seconds,String opener,String customer,String assistant,
                        String goal,String instruction,String policy,String judge,String source,int fromMs,int toMs,
                        String rubric,String ledger) {}
    public record Plan(Input input,List<String> disclosure,boolean external,BigDecimal estimate,String signature){}
    public record Submit(Input input,String signature,BigDecimal budget,boolean authorized,String requestId){}
    public record Result(Map<String,Object> data,short[] caller,short[] assistant){}
    public record Signal(int seq,String pcm,String action,String text){}
}
