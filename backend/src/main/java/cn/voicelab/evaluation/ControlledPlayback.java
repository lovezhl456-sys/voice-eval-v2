package cn.voicelab.evaluation;

import cn.voicelab.audio.Audio;
import cn.voicelab.common.Problem;
import cn.voicelab.control.*;
import cn.voicelab.library.Sample;
import java.util.List;
import java.util.concurrent.CancellationException;
import java.util.function.BooleanSupplier;

/** 仅接受已生成的合成输入与受控会话，复用原有写轨、停止与判定路径。 */
public final class ControlledPlayback {
    private ControlledPlayback(){}
    public static Recording run(Sample sample,short[] input,String rules,Timeline log,Session session,
                                MediaClock clock,BooleanSupplier cancelled){
        var measurements=new Measurements(sample,log,rules);
        Audio.Track caller=new Audio.Track(),assistant=new Audio.Track();
        int lag=0;
        String error="";
        try(session;clock){
            try{
                lag=Playback.drive(clock,session,sample,List.of(input),caller,assistant,measurements,log,cancelled,true);
            }catch(Exception failure){
                synchronized(session){
                    log.trace.playout().seal(assistant.millis(),failure instanceof CancellationException?"STOPPED":"ERROR",session.busy());
                }
                throw failure;
            }
        }catch(CancellationException stop){throw stop;}
        catch(Exception failure){
            error=Problem.reason(failure);log.add("error",error);
        }
        if(error.isEmpty())try{log.check();}catch(Problem failed){error=failed.getMessage();log.add("error",error);}
        return new Recording(measurements.result(caller.millis(),lag,error),caller.samples(),assistant.samples());
    }
}
