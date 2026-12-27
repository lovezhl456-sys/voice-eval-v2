package cn.voicelab.answers.inspection;

import cn.voicelab.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import static cn.voicelab.common.Problem.require;

/** 逐轮复查与同题核对要点均追加修订。旧版本可回查，不能覆盖原标注或改变自动验收。 */
@Service
public final class InspectionReviews {
    private final InspectionSource src;
    private final InspectionLog log;
    private final JdbcTemplate db;
    private final TransactionTemplate tx;
    InspectionReviews(InspectionSource src,InspectionLog log,JdbcTemplate db,TransactionTemplate tx){
        this.src=src;this.log=log;this.db=db;this.tx=tx;
    }
    public record Rubric(String intent,String subject,String conditions,String withdrawn,String key,boolean allowClarify,
                         @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_EMPTY)
                         String forbidden){}
    public record Active(int revision,Rubric value){}
    public Active active(String sample){
        if(sample.isBlank())return new Active(0,null);
        var rows=db.query("""
              SELECT revision,payload FROM vl_inspect_rubric WHERE sample_id=? AND turn_no=1 ORDER BY revision DESC LIMIT 1
              """,(rs,n)->new Active(rs.getInt(1),Json.read(rs.getString(2),Rubric.class)),sample);
        return rows.isEmpty()?new Active(0,null):rows.getFirst();
    }
    public record Revision(String run,String stamp,int turn,int version,Rubric rubric){}
    public record Decision(String outcome,Map<String,String> ratings,Integer usefulMs,Integer keyMs,
                           String reason,String reviewer,int rubricVersion,String sampleGroup,int seconds,String playback){}
    public record Mark(String run,String stamp,int turn,int version,String source,String judge,Decision value){}
    record Saved<T>(int revision,int turn,String moment,String source,String judge,T value){}

    static String text(String s,int size){
        require(s!=null&&s.length()<=size&&s.chars().noneMatch(Character::isISOControl),"请检查输入长度和特殊字符");
        return s.strip();
    }
    private InspectionSource.Input check(String run,String stamp,int turn){
        var x=src.inputs(List.of(run)).get(run);
        require(x.eligible()&&x.stamp().equals(stamp),"原始记录变化，请先刷新");
        require(turn>0&&turn<=SpokenTrack.scan(x,src.tracks(x)).turns().size(),"话轮无法核实");
        return x;
    }
    private int lock(InspectionSource.Input x,int turn){
        String fp=db.queryForObject("SELECT fingerprint FROM vl_sample WHERE id=? FOR UPDATE",String.class,x.sample());
        require(x.fingerprint().equals(fp),"用例指纹不符");
        return db.queryForObject("SELECT COALESCE(MAX(revision),0) FROM vl_inspect_rubric WHERE sample_id=? AND turn_no=?",
                Integer.class,x.sample(),turn);
    }
    public int rubric(Revision r){
        var x=check(r.run(),r.stamp(),r.turn());
        return append(x.sample(),x.fingerprint(),r.turn(),r.version(),r.rubric());
    }
    public int append(String sample,String fingerprint,int turn,int expected,Rubric a){
        require(a!=null,"请填写预期");
        var next=new Rubric(Problem.label(a.intent(),150,"问题意图"),text(a.subject(),120),text(a.conditions(),240),
                text(a.withdrawn(),240),text(a.key(),140),a.allowClarify(),text(Objects.toString(a.forbidden(),""),240));
        return tx.execute(s->{
            String fp=db.queryForObject("SELECT fingerprint FROM vl_sample WHERE id=? FOR UPDATE",String.class,sample);
            require(fingerprint.equals(fp),"用例指纹不符");
            var versions=db.queryForList("""
              SELECT revision FROM vl_inspect_rubric WHERE sample_id=? AND turn_no=? ORDER BY revision DESC LIMIT 1 FOR UPDATE
              """,Integer.class,sample,turn);
            int old=versions.isEmpty()?0:versions.getFirst();
            require(old==expected,"要点已更新，请重新核对");
            db.update("INSERT INTO vl_inspect_rubric(sample_id,turn_no,revision,fingerprint,payload) VALUES(?,?,?,?,?)",
                    sample,turn,old+1,fingerprint,Json.write(next));
            return old+1;
        });
    }

    static void validate(Decision v,SpokenTrack.Slice s,short[] audio){
        require(v!=null&&v.ratings()!=null&&InspectionEngine.FIELDS.equals(v.ratings().keySet())
                &&v.ratings().values().stream().allMatch(a->a!=null&&Set.of("YES","NO","UNKNOWN","NA").contains(a))
                &&Set.of("DIRECT","CLARIFY","OFF_TOPIC","PARTIAL","GENERAL","UNKNOWN","NO_AUDIO","HOLD").contains(
                Objects.toString(v.outcome(),"")),"请核对各项判断");
        require(v.seconds()>=0&&v.seconds()<=3600&&Set.of("MANUAL","RISK","CONTROL").contains(Objects.toString(v.sampleGroup(),"")),
                "请检查抽样来源");
        require(Set.of("COMPLETE","CUT","UNKNOWN","NONE").contains(Objects.toString(v.playback(),"")),"请核对实播完整性");
        if(Set.of("COMPLETE","CUT").contains(v.playback()))require(s.voiceMs()!=null,"没有实播音轨可确认");
        if("NONE".equals(v.playback()))require(s.voiceMs()==null,"听到了声音，请复查播出状态");
        boolean ok=Set.of("DIRECT","CLARIFY").contains(v.outcome());
        if(ok)require(!"CUT".equals(v.playback()),"实播已截断，请核准是否只能确认部分内容");
        if(ok){
            require(s.needsAnswer()&&s.voiceMs()!=null&&"YES".equals(v.ratings().get("intent"))
                    &&!v.ratings().containsValue("NO")&&!v.ratings().containsValue("UNKNOWN"),"尚有否定、待核或无实播，不能确认有效");
            require("DIRECT".equals(v.outcome())?"YES".equals(v.ratings().get("coverage")):
                    "YES".equals(v.ratings().get("clarification")),"请核对完整性或必要澄清");
        }
        if(!s.needsAnswer())require(Set.of("HOLD","GENERAL","UNKNOWN").contains(v.outcome()),"本轮没有实答要求");
        if("HOLD".equals(v.outcome()))require(!s.needsAnswer()&&s.voiceMs()==null,"有应答要求或听到声音，请先复听核对");
        if("NO_AUDIO".equals(v.outcome()))require(s.voiceMs()==null,"检测到实际声音，请先核对播出内容");
        if(v.usefulMs()!=null||v.keyMs()!=null){
            require(s.needsAnswer()&&s.endMs()!=null&&s.voiceMs()!=null&&v.usefulMs()!=null&&
                    (ok||"PARTIAL".equals(v.outcome()))&&Set.of("YES","NA").contains(v.ratings().get("subject"))
                    &&"YES".equals(v.ratings().get("intent")),"请先核准正确对象和实播内容");
            require(v.keyMs()==null||v.keyMs()>=v.usefulMs()&&"DIRECT".equals(v.outcome()),"关键结果不能早于要点，澄清不计结果");
            for(Integer ms:Arrays.asList(v.usefulMs(),v.keyMs()))if(ms!=null){
                int left=Math.max(s.endMs(),s.voiceMs());
                require(ms>=left&&ms<s.stop()&&SpokenText.audibleAt(audio,ms,left,s.stop())!=null,
                        "听点需位于本轮用户末音之后的实播语音中");
            }
        }
        Problem.label(v.reviewer(),50,"复核人");
        text(v.reason(),360);
    }
    public int save(Mark r){
        var x=check(r.run(),r.stamp(),r.turn());
        var pcm=src.tracks(x);var slice=SpokenTrack.scan(x,pcm).turns().get(r.turn()-1);
        validate(r.value(),slice,pcm.assistant());
        require(r.source()!=null&&r.judge()!=null,"请核对分析版本");
        return tx.execute(s->{
            int version=lock(x,r.turn());
            require(version==r.value().rubricVersion(),"本题核对要点已变化，请刷新");
            if(version>0&&Set.of("DIRECT","CLARIFY").contains(r.value().outcome())){
                var rule=rubrics(Map.of(x.id(),x),false).getOrDefault(x.sample(),List.of()).stream().filter(m->m.turn()==r.turn()&&m.revision()==version)
                        .map(Saved::value).findFirst().orElseThrow(()->new Problem("核对要求与原题不符"));
                var ratings=r.value().ratings();
                require(rule.subject().isBlank()||"YES".equals(ratings.get("subject")),"需确认指定的回答对象");
                require(rule.conditions().isBlank()||"YES".equals(ratings.get("conditions")),"需核对有效条件");
                require(rule.withdrawn().isBlank()||"YES".equals(ratings.get("correction")),"需确认已撤回要求");
                require(!"CLARIFY".equals(r.value().outcome())||rule.allowClarify(),"要点未允许以澄清作答");
            }
            var rows=log.items(Map.of(x.id(),x));
            String latest=rows.stream().filter(i->i.local()!=null).map(InspectionLog.Item::id).findFirst().orElse("");
            require(r.source().equals(latest),"录音定位结果已变化，请刷新");
            String judge=rows.stream().filter(i->i.result()!=null&&i.turn()==r.turn()&&i.source().equals(latest))
                    .map(InspectionLog.Item::id).findFirst().orElse("");
            require(judge.equals(r.judge()),"模型意见已更新，请重新核对");
            int old=db.queryForObject("SELECT COALESCE(MAX(revision),0) FROM vl_inspect_review WHERE run_id=? AND turn_no=?",
                    Integer.class,r.run(),r.turn());
            require(old==r.version(),"复听意见已变化，请刷新");
            if(!"MANUAL".equals(r.value().sampleGroup())){
                require(old==0&&!judge.isEmpty()&&slice.needsAnswer(),"抽样只取未人工复核过的已判实播轮次");
                var raw=rows.stream().filter(i->i.id().equals(judge)).findFirst().orElseThrow().result().evidence();
                boolean control=Set.of("DIRECT","CLARIFY").contains(raw.outcome());
                require(!raw.guarded()&&!"UNKNOWN".equals(raw.outcome())&&
                    (control?"CONTROL":"RISK").equals(r.value().sampleGroup()),"抽样依据已有变化，请重新抽取");
            }
            db.update("""
                INSERT INTO vl_inspect_review(run_id,turn_no,revision,evidence,source_id,judge_id,payload)
                VALUES(?,?,?,?,?,?,?)
                """,x.id(),r.turn(),old+1,x.stamp(),r.source(),r.judge(),Json.write(r.value()));
            return old+1;
        });
    }
    // 整批读取，按原始投递及音频证据复查，互不沿用其他通话的人工结论。
    Map<String,List<Saved<Decision>>> marks(Map<String,InspectionSource.Input> inputs,boolean all){
        var data=new HashMap<String,List<Saved<Decision>>>();
        String ids=InspectionSource.params(inputs.size());
        db.query(("""
            SELECT run_id,evidence,revision,turn_no,DATE_FORMAT(created,'%%Y-%%m-%%dT%%H:%%i:%%sZ'),source_id,judge_id,payload
            FROM vl_inspect_review a WHERE run_id IN (%s) AND (? OR NOT EXISTS(
              SELECT 1 FROM vl_inspect_review b WHERE b.run_id=a.run_id AND b.turn_no=a.turn_no AND b.revision>a.revision))
            ORDER BY revision DESC,turn_no
            """).formatted(ids),rs->{
                var x=inputs.get(rs.getString(1));
                if(x.eligible()&&x.stamp().equals(rs.getString(2))){
                    var saved=new Saved<>(rs.getInt(3),rs.getInt(4),rs.getString(5),rs.getString(6),rs.getString(7),
                            Json.read(rs.getString(8),Decision.class));
                    data.computeIfAbsent(x.id(),k->new ArrayList<>()).add(saved);
                }
            },args(inputs.keySet(),all));
        return data;
    }
    private static Object[] args(Collection<String> ids,boolean all){
        var params=new ArrayList<Object>(ids);params.add(all);
        return params.toArray();
    }
    Map<String,List<Saved<Rubric>>> rubrics(Map<String,InspectionSource.Input> inputs,boolean all){
        var version=new HashMap<String,String>();
        for(var x:inputs.values())if(x.eligible())version.put(x.sample(),x.fingerprint());
        var data=new HashMap<String,List<Saved<Rubric>>>();
        if(version.isEmpty())return data;
        db.query(("""
            SELECT sample_id,fingerprint,revision,turn_no,DATE_FORMAT(created,'%%Y-%%m-%%dT%%H:%%i:%%sZ'),payload
            FROM vl_inspect_rubric a WHERE sample_id IN (%s) AND (? OR NOT EXISTS(
              SELECT 1 FROM vl_inspect_rubric b WHERE b.sample_id=a.sample_id AND b.turn_no=a.turn_no AND b.revision>a.revision))
            ORDER BY revision DESC,turn_no
            """).formatted(InspectionSource.params(version.size())),rs->{
                String key=rs.getString(1);
                if(rs.getString(2).equals(version.get(key))){
                    var saved=new Saved<>(rs.getInt(3),rs.getInt(4),rs.getString(5),"","",Json.read(rs.getString(6),Rubric.class));
                    data.computeIfAbsent(key,k->new ArrayList<>()).add(saved);
                }
            },args(version.keySet(),all));
        return data;
    }
}
