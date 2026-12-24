package cn.voicelab.control;

import java.util.concurrent.locks.LockSupport;
import java.util.concurrent.CancellationException;
import cn.voicelab.common.Problem;

public final class Clock {
    private final long started=System.nanoTime();
    private int maxLag;
    public void tick(int ms) {
        long left=started+ms*1_000_000L-System.nanoTime();
        while(left>0){
            LockSupport.parkNanos(left);
            if(Thread.interrupted())throw new CancellationException();
            left=started+ms*1_000_000L-System.nanoTime();
        }
        maxLag=Math.max(maxLag,(int)(-left/1_000_000L));
        if(maxLag>2000) throw new Problem("媒体调度落后超过 2 秒");
    }
    public int lag(){return maxLag;}
}
