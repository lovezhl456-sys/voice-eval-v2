package cn.voicelab.lab.fulfillment;

import java.util.List;
import java.util.Map;

/** 沙箱只接受动作代号，不接受可执行脚本、真实工具地址、账号或对话文本。 */
public final class Fulfillment {
    private Fulfillment(){}
    static final String RULE_VERSION="fulfillment-v1";
    static final String PASS="PASS",FAIL="FAIL",REVIEW="REVIEW";

    public record Step(String action,String object,String key,String receipt){}
    public record Input(String scenario,Boolean adapter,String audio,List<Step> steps){}
    public record Save(String requestId,Input input){}
    public record Preset(String id,String name,String description,Input input){}
    public record Scenario(String id,String name,int version,String goal,List<String> required,List<String> forbidden,
                           Map<String,String> objects,Map<String,String> actions,List<Preset> presets){}
    public record History(String id,String scenario,String status,String created){}
    public record Catalog(List<Scenario> scenarios,Map<String,String> receipts,Map<String,String> audioStates,
                          List<History> history){}

    /** 未提供相应来源时计数为 null，不能把未知的写入次数显示为零。 */
    public record Metrics(Integer requests,Integer writes,Integer rollbacks,Integer replayed,Integer active,
                          Integer spoken,Integer legacyMatches){}
    public record Event(int step,String action,String object,String key,String receipt,String label,String detail,
                        Integer writes,boolean duplicate,Integer active,boolean played){}
    public record Check(String code,String label,String status,String reason,List<Integer> steps){}
    public record Finding(String code,String status,String reason,int step){}
    public record Change(String field,String before,String expected,String after,String status){}
    public record Lab(String id,String status,String created,boolean hasAudio,Integer durationMs,
                      Integer legacyMatches,boolean assisted){}
    public record Result(String source,String scenario,int version,String ruleVersion,String verdict,String summary,
                         List<Check> checks,List<Finding> findings,List<Event> events,List<Change> changes,
                         Metrics metrics,Lab lab){}
}
