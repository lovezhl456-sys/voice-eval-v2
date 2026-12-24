package cn.voicelab.jobs;

import java.math.BigDecimal;
import java.util.List;

public record Plan(String title, String mode, String scope, List<String> samples, List<String> targets,
                   int repeats, String basis, String basisSlot, String signature, int total, BigDecimal estimate,
                   boolean external, List<String> disclosure) {
    public record Input(String title,String mode,List<String> samples,List<String> targets,int repeats,
                        String basis,String basisSlot) {}
    public record Submit(Input input,String signature,boolean authorized,BigDecimal budget,String requestId) {}
    public record Ticket(String jobId) {}
}
