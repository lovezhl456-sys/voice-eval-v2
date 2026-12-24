package cn.voicelab.regression;

import cn.voicelab.common.Problem;
import org.slf4j.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name="voice.worker",havingValue="true",matchIfMissing=true)
class RegressionWorker {
    private static final Logger log=LoggerFactory.getLogger(RegressionWorker.class);
    private final JdbcTemplate db;
    private final RunQueue queue;
    private final PlanBook book;
    private final RunReports reports;
    private final long started=System.currentTimeMillis();
    RegressionWorker(JdbcTemplate db,RunQueue queue,PlanBook book,RunReports reports){
        this.db=db;this.queue=queue;this.book=book;this.reports=reports;
    }
    @Scheduled(fixedDelay=3000)
    void calendar(){
        if(!book.canRun())return;
        long now=System.currentTimeMillis();
        for(String plan:db.queryForList("""
            SELECT id FROM vl_reg_plan WHERE state='ACTIVE' AND next_due<=? ORDER BY next_due LIMIT 32
            """,String.class,now)){
            try{queue.due(plan,System.currentTimeMillis(),started);}
            catch(RuntimeException e){log.warn("排期检查未提交，将重新核查。{}",e.getClass().getSimpleName());}
        }
    }

    @Scheduled(fixedDelay=1100)
    void finish(){
        for(String run:db.queryForList("""
            SELECT r.id FROM vl_reg_run r WHERE r.status='RUNNING'
            AND NOT EXISTS(SELECT 1 FROM vl_reg_task t JOIN vl_job j ON t.job_id=j.id
              WHERE t.run_id=r.id AND j.status IN ('QUEUED','RUNNING','PAUSING','PAUSED','STOPPING'))
            ORDER BY r.created_ms LIMIT 12
            """,String.class)){
            try{reports.calculate(run);}
            catch(RuntimeException e){
                String notice=e instanceof Problem?e.getMessage():"计算失败，请核对证据后重算，无需重拨";
                log.warn("回归报告计算失败。{}",e.getClass().getSimpleName());
                db.update("UPDATE vl_reg_run SET status='REPORT_ERROR',notice=? WHERE id=? AND status='RUNNING'",notice,run);
            }
        }
    }
}
