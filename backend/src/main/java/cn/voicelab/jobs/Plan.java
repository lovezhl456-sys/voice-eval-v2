package cn.voicelab.jobs;

import java.math.BigDecimal;
import java.util.List;

public record Plan(String title, String mode, String scope, List<String> samples, List<String> targets,
                   int repeats, String basis, String basisSlot, String signature, int total, BigDecimal estimate,
                   boolean external, List<String> disclosure, Selection selection, List<Step> steps, String rules,
                   String routeHash) {
    public record Selection(String job,List<String> runs) {}
    public record Step(String sample,String target,String slot,int round,String source,boolean reuse) {}
    public record Input(String title,String mode,List<String> samples,List<String> targets,int repeats,
                        String basis,String basisSlot,Selection selection) {}
    public record Submit(Input input,String signature,boolean authorized,BigDecimal budget,String requestId,String holdoutStamp) {
        public Submit(Input input,String signature,boolean authorized,BigDecimal budget,String requestId){
            this(input,signature,authorized,budget,requestId,null);
        }
    }
    public record Ticket(String jobId) {}
    public Input input(){return new Input(title,mode,samples,targets,repeats,basis,basisSlot,selection);}
}
