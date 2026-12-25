package cn.voicelab.labeling.quality;

import cn.voicelab.common.*;
import cn.voicelab.audio.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.labeling.quality.ReviewRules.*;

// 领取接口不返回原件编号、标题、模型分数、原答案、对方结论或可下载整段录音的地址。
@Service
public class ReviewDesk {
    public record Vote(String code,String reviewer,String item,String stage,String receipt,Answer choice,int elapsed){}
    public record Judge(String reviewer,Answer choice,int elapsed){}
    private final String session=ReviewRounds.key();
    private final JdbcTemplate db;
    private final AudioStore audio;
    private final PolicyGate gate;
    public ReviewDesk(JdbcTemplate db,AudioStore audio,PolicyGate gate){
        this.db=db;this.audio=audio;this.gate=gate;
    }
    private record Ticket(String id,String kind,String subject,String policy,String a,String b,String side){}
    private record Item(String id,int seq,String state,Window window){}
    private record Ballot(String reviewer,Answer data){}
    private Ticket find(String code,String name){
        require(code!=null&&code.length()==36,"请使用这次盲审的个人入口");
        var rows=db.query("""
          SELECT id,kind,subject,policy_id,reviewer_a,reviewer_b,IF(seat_a=?,'A','B')
          FROM vl_check_round WHERE seat_a=? OR seat_b=? FOR UPDATE
          """,(r,n)->new Ticket(r.getString(1),r.getString(2),r.getString(3),r.getString(4),r.getString(5),r.getString(6),r.getString(7)),
          code,code,code);
        require(rows.size()==1,"入口已失效或不属于本实例");
        Ticket t=rows.getFirst();
        String own="A".equals(t.side())?t.a():t.b(),peer="A".equals(t.side())?t.b():t.a();
        require(!sameName(name,peer),"两份意见须由不同人员独立填写");
        require(own==null||sameName(own,name),"该入口已绑定另一位复核人");
        if(own==null)db.update("A".equals(t.side())?"UPDATE vl_check_round SET reviewer_a=? WHERE id=?":
                "UPDATE vl_check_round SET reviewer_b=? WHERE id=?",name,t.id());
        return t;
    }
    private Map<String,Ballot> ballots(String id){
        var result=new HashMap<String,Ballot>();
        db.query("""
            SELECT seat,stage,reviewer,choice FROM vl_check_vote WHERE item_id=?
            """,r->{result.put(r.getString(1)+r.getString(2),
                new Ballot(r.getString(3),Json.read(r.getString(4),Answer.class)));},id);
        return result;
    }
    private void insert(String item,String side,String stage,String name,Answer answer,int elapsed){
        require(elapsed>=0&&elapsed<=86400000,"用时异常，请重载后提交");
        db.update("INSERT INTO vl_check_vote(item_id,seat,stage,reviewer,choice,elapsed_ms) VALUES(?,?,?,?,?,?)",
                item,side,stage,name,Json.write(answer),elapsed);
    }
    private String receipt(String code,String id,String phase,String name){
        return Json.digest(List.of(session,code,id,phase,normal(name)));
    }
    @Transactional
    public Object desk(Vote req){
        String name=reviewer(req.reviewer());
        Ticket t=find(req.code(),name);
        var items=db.query("""
            SELECT i.id,i.seq,i.state,i.task FROM vl_check_item i
            WHERE i.round_id=? AND NOT EXISTS(SELECT 1 FROM vl_check_vote v
              WHERE v.item_id=i.id AND v.seat=? AND v.stage='FINAL')
            ORDER BY i.seq LIMIT 1 FOR UPDATE
            """,(rs,n)->new Item(rs.getString(1),rs.getInt(2),rs.getString(3),Json.read(rs.getString(4),Window.class)),t.id(),t.side());
        int total=db.queryForObject("SELECT COUNT(*) FROM vl_check_item WHERE round_id=?",Integer.class,t.id());
        if(items.isEmpty()){
            if(req.choice()!=null)throw new Problem(409,"本席已提交，请重新查看进度");
            return Map.of("finished",true,"total",total);
        }
        var item=items.getFirst();
        var votes=ballots(item.id());
        var first=votes.get(t.side()+"FIRST");
        boolean before=t.subject().equals("TURN")&&first==null;
        String stage=before?"FIRST":"FINAL";
        String receipt=receipt(req.code(),item.id(),stage,name);
        if(req.choice()!=null){
            if(!item.id().equals(req.item())||!stage.equals(req.stage())||!receipt.equals(req.receipt()))
                throw new Problem(409,"该判断已提交或材料已换，请重新打开当前任务");
            var checked=check(t.subject(),item.window(),req.choice(),before);
            insert(item.id(),t.side(),stage,name,checked,req.elapsed());
            if(!before){
                votes.put(t.side()+"FINAL",new Ballot(name,checked));
                if("SPOT".equals(t.kind())&&!matches(t.subject(),item.window(),checked))
                    gate.decision(item.id(),t.policy(),t.kind(),"RECHECK",false);
                if(votes.containsKey("AFINAL")&&votes.containsKey("BFINAL"))settle(t,item,votes);
            }
            return Map.of("saved",true);
        }
        var result=new LinkedHashMap<String,Object>();
        result.put("item",item.id());result.put("receipt",receipt);result.put("seq",item.seq());result.put("total",total);
        result.put("subject",t.subject());result.put("stage",stage);
        if(first!=null)result.put("initial",first.data().value());
        var w=item.window();
        int stop=before?w.stop():w.to();
        result.put("duration",stop-w.from());
        if(t.subject().equals("TURN"))result.put("point",w.stop()-w.from());
        var doc=Json.parse(db.queryForObject("SELECT payload FROM vl_annotation WHERE id=? AND version=?",
                String.class,w.id(),w.version()));
        result.put("audio",clip(doc.path("track").asText(),w.from(),stop));
        if(t.subject().equals("TURN")&&!doc.path("other").asText("").isBlank())
            result.put("peer",clip(doc.path("other").asText(),w.from(),stop));
        return result;
    }
    public Object replay(String itemId){
        var rows=db.queryForList("""
            SELECT i.task,a.payload FROM vl_check_item i JOIN vl_annotation a
            ON i.annotation_id=a.id AND i.version=a.version
            WHERE i.id=? AND i.state<>'OPEN'
            """,itemId);
        require(!rows.isEmpty(),"请等两席均提交后再复听");
        Window w=Json.read(rows.getFirst().get("task").toString(),Window.class);
        var data=Json.parse(rows.getFirst().get("payload").toString());
        var packet=new HashMap<String,Object>();
        packet.put("duration",w.to()-w.from());
        packet.put("audio",clip(data.path("track").asText(),w.from(),w.to()));
        String peer=data.path("other").asText("");
        if(!peer.isBlank())packet.put("peer",clip(peer,w.from(),w.to()));
        return packet;
    }
    private String clip(String id,int start,int end){
        short[] pcm=Audio.annotationTrack(audio.file(id));
        require(start>=0&&end>start&&end-start<=33000&&end*16<=pcm.length,"试听范围不在原声内");
        return Base64.getEncoder().encodeToString(Audio.wav(Arrays.copyOfRange(pcm,start*16,end*16)));
    }
    private void settle(Ticket t,Item item,Map<String,Ballot> votes){
        Answer a=votes.get("AFINAL").data(),b=votes.get("BFINAL").data();
        boolean agree=agree(a,b);
        if(t.subject().equals("TURN")){
            Answer firstA=votes.get("AFIRST").data(),firstB=votes.get("BFIRST").data();
            agree=agree&&agree(firstA,firstB)&&agree(firstA,a)&&agree(firstB,b);
        }
        boolean same=matches(t.subject(),item.window(),a)&&matches(t.subject(),item.window(),b);
        if("BOUNDARY".equals(t.subject())&&matches(t.subject(),item.window(),a)!=matches(t.subject(),item.window(),b))agree=false;
        String state=agree?"AGREED":"CONFLICT";
        db.update("UPDATE vl_check_item SET state=?,decision=?,matches_reference=? WHERE id=?",
                state,agree?Json.write(a):null,agree?same:null,item.id());
        gate.decision(item.id(),t.policy(),t.kind(),state,same);
    }
    @Transactional
    public Object judge(String itemId,Judge req){
        String name=reviewer(req.reviewer());
        var rows=db.queryForList("""
            SELECT i.task,i.state,r.subject,r.kind,r.policy_id,r.reviewer_a,r.reviewer_b
            FROM vl_check_item i JOIN vl_check_round r ON r.id=i.round_id
            WHERE i.id=? FOR UPDATE
            """,itemId);
        require(!rows.isEmpty(),"未找到需裁决的样本");
        var row=rows.getFirst();
        if(!"CONFLICT".equals(row.get("state")))throw new Problem(409,"只处理仍有争议的样本，请刷新查看结论");
        require(!sameName(name,(String)row.get("reviewer_a"))&&!sameName(name,(String)row.get("reviewer_b")),
                "请由未参与前两次判断的第三人裁决");
        var w=Json.read(row.get("task").toString(),Window.class);
        String subject=row.get("subject").toString();
        Answer choice=check(subject,w,req.choice(),false);
        require(!choice.note().isBlank(),"请说明裁决依据或仍无法确认的原因");
        insert(itemId,"JUDGE","DECISION",name,choice,req.elapsed());
        boolean ok=matches(subject,w,choice);
        String state=choice.value().equals("UNSURE")?"RECHECK":"DECIDED";
        db.update("UPDATE vl_check_item SET state=?,decision=?,matches_reference=? WHERE id=?",state,Json.write(choice),ok,itemId);
        gate.decision(itemId,(String)row.get("policy_id"),row.get("kind").toString(),state,ok);
        return Map.of("state",state);
    }
}
