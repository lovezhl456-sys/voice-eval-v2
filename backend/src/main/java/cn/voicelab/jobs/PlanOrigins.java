package cn.voicelab.jobs;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import static cn.voicelab.common.Problem.require;

/** 指定投递、补跑与基线的来源。link 是所选批次中的位置，run 指向实际采集记录。 */
@Component
final class PlanOrigins {
    record Origin(int index,String link,String run,String job,String slot,String target){}
    record Links(List<Origin> basis,List<Origin> selected){}
    private record Position(String sample,int round,String slot){}
    private record Entry(String link,String run,String job,String slot,String target){
        Origin at(int index){return new Origin(index,link,run,job,slot,target);}
    }
    private final JdbcTemplate db;
    PlanOrigins(JdbcTemplate db){this.db=db;}

    private Map<Position,Entry> entries(String job){
        Map<Position,Entry> result=new HashMap<>();
        db.query("""
            SELECT r.sample_id,r.round_no,r.slot,r.id,o.id,o.job_id,o.slot,o.target_id
            FROM vl_run r JOIN vl_run o ON o.id=COALESCE(r.reused_id,r.id)
            WHERE r.job_id=? AND o.reused_id IS NULL AND r.sample_id=o.sample_id
              AND r.slot=o.slot AND r.target_id=o.target_id AND r.round_no=o.round_no
            """,rs->{
                var key=new Position(rs.getString(1),rs.getInt(2),rs.getString(3));
                var entry=new Entry(rs.getString(4),rs.getString(5),rs.getString(6),rs.getString(7),rs.getString(8));
                require(result.put(key,entry)==null,"原任务存在重复题次，请先核对原始记录");
            },job);
        return result;
    }

    Links read(Plan p){
        var basis=new ArrayList<Origin>();
        var selected=new ArrayList<Origin>();
        if(p.selection()==null&&p.basis().isEmpty())return new Links(basis,selected);
        boolean linked=p.selection()!=null&&p.basis().equals(p.selection().job());
        Map<Position,Entry> prior=p.basis().isEmpty()?Map.of():entries(p.basis());
        Map<Position,Entry> source=p.selection()==null?Map.of():linked?prior:entries(p.selection().job());
        for(int i=0;i<p.steps().size();i++){
            var s=p.steps().get(i);
            if(!p.basis().isEmpty()){
                var old=prior.get(new Position(s.sample(),s.round(),p.basisSlot()));
                require(old!=null&&(basis.isEmpty()||basis.getFirst().target().equals(old.target())),
                        "基线题次缺失或原始版本不一致");
                basis.add(old.at(i));
            }
            if(p.selection()!=null){
                var item=source.get(new Position(s.sample(),s.round(),linked?p.basisSlot():s.slot()));
                require(item!=null&&item.link().equals(s.source())&&(linked||item.target().equals(s.target())),
                        "指定的原始投递或版本发生变化");
                selected.add(item.at(i));
            }
        }
        return new Links(basis,selected);
    }
}
