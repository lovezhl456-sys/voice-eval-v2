package cn.voicelab.reports;

import cn.voicelab.common.Json;
import cn.voicelab.evaluation.Observation;
import cn.voicelab.library.Sample;
import cn.voicelab.reports.BatchSource.Entry;
import java.util.*;

// 仅传递计数。以生成题目时冻结的判据为准，不把原文、识别文字或后续人工修订带入分享和趋势。
final class RecognitionMetrics {
    private RecognitionMetrics(){}
    static void record(Map<String,Integer> metrics,String source,Sample.Spec spec,Observation obs,boolean done){
        metrics.remove("transcriptOnly");metrics.remove("textEdits");metrics.remove("textLength");
        if(!"USER".equals(source)||spec.rule()==null||!spec.rule().contains("\"labelEvent\""))return;
        var event=Json.parse(spec.rule()).path("labelEvent");
        if(!"ASR".equals(event.path("action").asText()))return;
        metrics.put("transcriptOnly",1);
        if(!done||obs==null)return;
        var check=RecognitionReview.assess(event.path("reference").asText(""),"DONE",obs.verdict(),obs.heard());
        if(check.score()==null)return;
        metrics.put("textEdits",check.score().edits());
        metrics.put("textLength",check.score().length());
    }
    static boolean scored(Entry e){
        return e!=null&&e.metrics().containsKey("transcriptOnly")&&e.metrics().containsKey("textLength");
    }
    static void summarize(Map<String,Object> result,Collection<Entry> items,Set<String> common){
        int total=0,planned=0,judged=0,hits=0,edits=0,letters=0,shared=0,sharedEdits=0,sharedLetters=0;
        for(var e:items){
            if(e==null)continue;
            total++;
            if(!e.metrics().containsKey("transcriptOnly"))continue;
            planned++;
            if(!scored(e))continue;
            int diff=e.metrics().get("textEdits"),length=e.metrics().get("textLength");
            judged++;edits+=diff;letters+=length;
            if(diff==0)hits++;
            if(common.contains(e.key())){
                shared++;sharedEdits+=diff;sharedLetters+=length;
            }
        }
        if(planned==0)return;
        result.put("asrPlanned",planned);result.put("asrScored",judged);result.put("asrHits",hits);
        result.put("asrEdits",edits);result.put("asrChars",letters);
        result.put("commonAsr",shared);result.put("commonEdits",sharedEdits);result.put("commonChars",sharedLetters);
        result.put("timingPlanned",total-planned);
    }
}
