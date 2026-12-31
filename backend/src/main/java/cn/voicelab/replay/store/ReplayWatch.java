package cn.voicelab.replay.store;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;

/** 只在投递期间检查远端停止和互斥锁。正常收尾不能中断正在读数据库的虚拟线程。 */
final class ReplayWatch implements AutoCloseable {
    private final CountDownLatch finished=new CountDownLatch(1);
    private final AtomicBoolean abort;
    private final Thread watcher;

    ReplayWatch(BooleanSupplier stop,AtomicBoolean abort){
        this.abort=abort;
        var signal=finished;
        watcher=Thread.startVirtualThread(()->{
            try{
                while(!signal.await(180,TimeUnit.MILLISECONDS)){
                    if(stop.getAsBoolean()){
                        abort.set(true);
                        return;
                    }
                }
            }catch(InterruptedException interrupted){
                abort.set(true);
                Thread.currentThread().interrupt();
            }catch(RuntimeException failure){
                // 查询失败仍须按失去执行权处理，不能在收尾时吞掉真实故障。
                abort.set(true);
            }
        });
    }

    @Override public void close(){
        finished.countDown();
        boolean interrupted=false;
        while(watcher.isAlive()){
            try{watcher.join();}
            catch(InterruptedException stop){abort.set(true);interrupted=true;}
        }
        if(interrupted)Thread.currentThread().interrupt();
    }
}
