package cn.voicelab.answers.inspection;

import cn.voicelab.common.Json;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;
import static cn.voicelab.answers.inspection.InspectionEngine.*;

/** 只显示校验过的记录。同一原始投递在原批与补跑页共享结果。 */
@Component
final class InspectionLog {
    final JdbcTemplate db;
    private final InspectionReceipts receipts;
    InspectionLog(JdbcTemplate db,InspectionReceipts receipts){this.db=db;this.receipts=receipts;}
    record Item(String id,String run,String step,int turn,String state,int version,String source,
                String reader,String judge,String notice,String updated,Local local,Model result,List<InspectionReceipts.Receipt> receipts){
        Item history(List<InspectionReceipts.Receipt> bills){
            return new Item(id,run,step,turn,state,version,source,reader,judge,notice,updated,local,result,bills);
        }
    }
    static String localId(InspectionSource.Input input,String reader){
        return Json.digest(List.of(BUILD,input.stamp(),reader));
    }
    static String judgeId(String local,int turn,String judge){
        return Json.digest(List.of(BUILD,"semantic",local,turn,judge));
    }
    List<Item> items(Map<String,InspectionSource.Input> inputs){
        var result=new ArrayList<Item>();
        db.query("""
            SELECT id,run_id,step,turn_no,state,version,source_id,reader_hash,judge_hash,evidence,
               notice,result,DATE_FORMAT(updated,'%Y-%m-%dT%H:%i:%sZ') moment
            FROM vl_inspect_task WHERE run_id IN (
            """+InspectionSource.params(inputs.size())+") ORDER BY seq DESC",rs->{
            String id=rs.getString("id"),run=rs.getString("run_id"),reader=rs.getString("reader_hash");
            var x=inputs.get(run);
            if(!x.eligible()||!x.stamp().equals(rs.getString("evidence")))return;
            boolean local="LOCAL".equals(rs.getString("step"));
            String base=localId(x,reader),judge=rs.getString("judge_hash"),body=rs.getString("result");
            int turn=rs.getInt("turn_no");
            if(!base.equals(rs.getString("source_id"))||!id.equals(local?base:judgeId(base,turn,judge)))return;
            result.add(new Item(id,run,rs.getString("step"),turn,rs.getString("state"),rs.getInt("version"),
                    base,reader,judge,rs.getString("notice"),rs.getString("moment"),
                    local&&body!=null?Json.read(body,Local.class):null,!local&&body!=null?Json.read(body,Model.class):null,List.of()));
        },inputs.keySet().toArray());
        var bills=receipts.read(result.stream().filter(t->t.turn()>0).map(Item::id).toList());
        return bills.isEmpty()?result:result.stream().map(x->x.history(bills.getOrDefault(x.id(),List.of()))).toList();
    }
    Local ready(String key,InspectionSource.Input x){
        var list=db.query("""
            SELECT result FROM vl_inspect_task WHERE id=? AND run_id=? AND evidence=? AND step='LOCAL' AND state='DONE'
            """,(rs,n)->Json.read(rs.getString(1),Local.class),key,x.id(),x.stamp());
        require(list.size()==1,"请先完成这一版的本机实播分析");
        return list.getFirst();
    }
}
