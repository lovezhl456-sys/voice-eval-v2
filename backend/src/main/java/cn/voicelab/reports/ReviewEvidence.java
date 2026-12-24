package cn.voicelab.reports;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

/** 每通按盲评组、轮次和评审人取最后意见，普通听评单独成组。 */
record ReviewEvidence(long revision, int count, boolean severe, Double natural,
                      boolean pending, boolean rejected, boolean disputed, boolean adjudicatedFail,
                      long quickRevision, String quick) {
    static final ReviewEvidence NONE=new ReviewEvidence(0,0,false,null,false,false,false,false,0,"");
    ReviewEvidence withQuick(long id,String verdict){
        if(id==0)return this;
        return new ReviewEvidence(revision,count,severe,natural,pending,rejected,disputed,adjudicatedFail,id,verdict);
    }
    boolean flagged(){return "ISSUE".equals(quick)||"UNSURE".equals(quick);}
    record Vote(long id, String reviewer, String verdict, boolean severe, Integer natural) {}
    record Outcome(String decision, boolean conflict, boolean adjudicated) {}

    static Outcome resolve(Collection<Vote> latest, boolean blind) {
        Set<String> labels=new HashSet<>();
        long last=0;
        Vote ruling=null;
        for(var v:latest){
            if(blind && "裁决".equals(v.reviewer()))ruling=v;
            else {
                labels.add(v.verdict());
                last=Math.max(last,v.id());
            }
        }
        // 新意见出现后旧裁决失效，重新检查最新一轮共识。
        if(ruling!=null && ruling.id()>last)return new Outcome(ruling.verdict(),false,true);
        if(labels.size()>1)return new Outcome("分歧",true,false);
        if(labels.isEmpty() || (blind && latest.stream().filter(v->!"裁决".equals(v.reviewer())).count()<2))
            return new Outcome("待评",false,false);
        return new Outcome(labels.iterator().next(),false,false);
    }

    private record Group(String panel, int turn) {}
    private static ReviewEvidence summarize(Map<Group,List<Vote>> groups){
        int count=0;
        long revision=0;
        boolean severe=false,pending=false,rejected=false,disputed=false,adjudicatedFail=false;
        var grades=new IntSummaryStatistics();
        for(var entry:groups.entrySet()){
            var result=resolve(entry.getValue(),!entry.getKey().panel().isBlank());
            boolean fail="FAIL".equals(result.decision());
            disputed|=result.conflict();
            rejected|=fail;
            adjudicatedFail|=result.adjudicated()&&fail;
            pending|=!fail&&!"PASS".equals(result.decision());
            for(var v:entry.getValue()){
                count++;
                revision=Math.max(revision,v.id());
                severe|=v.severe();
                if(v.natural()!=null)grades.accept(v.natural());
            }
        }
        return new ReviewEvidence(revision,count,severe,grades.getCount()>0?grades.getAverage():null,
                pending,rejected,disputed,adjudicatedFail,0,"");
    }

    static Map<String,ReviewEvidence> load(JdbcTemplate db,BatchSource.Line line){
        Map<String,Map<Group,List<Vote>>> groups=new HashMap<>();
        db.query("""
            SELECT h.run_id,h.panel_id,h.turn_no,h.id,h.reviewer,h.verdict,h.severe,
                   h.grades->>'$.natural' natural_grade
            FROM vl_run r JOIN vl_hearing h ON h.run_id=COALESCE(r.reused_id,r.id)
            WHERE r.job_id=? AND r.slot=? AND NOT EXISTS (
               SELECT 1 FROM vl_hearing newer WHERE newer.run_id=h.run_id AND newer.panel_id=h.panel_id
               AND newer.turn_no=h.turn_no AND newer.reviewer=h.reviewer AND newer.id>h.id)
            """,rs->{
            int grade=rs.getInt("natural_grade");
            var vote=new Vote(rs.getLong("id"),rs.getString("reviewer"),rs.getString("verdict"),
                    rs.getBoolean("severe"),grade>0?grade:null);
            var key=new Group(rs.getString("panel_id"),rs.getInt("turn_no"));
            groups.computeIfAbsent(rs.getString("run_id"),k->new HashMap<>())
                  .computeIfAbsent(key,k->new ArrayList<>()).add(vote);
        },line.job(),line.slot());
        Map<String,ReviewEvidence> result=new HashMap<>();
        groups.forEach((id,g)->result.put(id,summarize(g)));
        return result;
    }
}
