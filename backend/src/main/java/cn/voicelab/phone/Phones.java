package cn.voicelab.phone;

import cn.voicelab.common.Problem;
import cn.voicelab.control.*;
import cn.voicelab.systems.*;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.stereotype.Service;

@Service
@EnableConfigurationProperties(PhoneConfig.class)
public class Phones {
    public record Live(short[] caller,short[] assistant,int lag) {}
    private final PhoneConfig cfg;
    private final Connections connections;
    public Phones(PhoneConfig cfg,Connections connections){this.cfg=cfg;this.connections=connections;}
    public Map<String,Object> details(){return Map.of("port",cfg.port(),"extension",cfg.extension(),
            "rtp",cfg.rtpStart(),"dial",!cfg.dial().isBlank(),"address",cfg.advertise());}
    public Map<String,Object> route(String mode) {
        return mode.equals("DIRECT")?Map.of():Map.of("config",cn.voicelab.common.Json.digest(cfg));
    }

    public Live answer(Target target,Timeline log,BooleanSupplier stopped) {
        try(Session engine=connections.open(target,log,"",stopped); Receiver server=new Receiver(cfg,false,engine,log,stopped,"",log.trace)){
            server.serve();
            return new Live(server.caller.samples(),server.assistant.samples(),server.lag());
        }catch(IOException e){throw new Problem("来电监听端口不可用，请检查 SIP 和 RTP 设置");}
    }

    public Session dial(Target target,Timeline log,BooleanSupplier stopped,String instruction,boolean pcma) {
        if(target.kind().equals("SIP"))return new DialSession(cfg,false,pcma,log,stopped,"");
        Timeline events=new Timeline();
        Session engine=connections.open(target,events,instruction,stopped);
        Receiver receiver;
        String callKey=Sip.nonce();
        try {receiver=new Receiver(cfg,true,engine,events,stopped,callKey,log.trace);}
        catch(IOException e){engine.close();throw new Problem("本机 SIP/RTP 端口被占用");}
        FutureTask<Void> inbound=new FutureTask<>(()->{
            try(receiver;engine){ receiver.serve();return null; }
            catch(Exception e){if(!stopped.getAsBoolean())log.fail(Problem.reason(e));throw e;}
        });
        Thread thread=new Thread(inbound,"voice-rtp"); thread.setDaemon(true); thread.start();
        DialSession phone;
        try {phone=new DialSession(cfg,true,pcma,log,stopped,callKey);}
        catch(RuntimeException ex){receiver.close();inbound.cancel(true);throw ex;}
        return new Session() {
            @Override public short[] tick(short[] pcm) {log.check();return phone.tick(pcm);}
            @Override public boolean busy(){return engine.busy();}
            @Override public void close(){
                phone.close();
                try {inbound.get(target.kind().equals("FISH")?4500:1200,TimeUnit.MILLISECONDS);}
                catch(Exception ex){receiver.close();inbound.cancel(true);log.fail("电话接收端未正常结束");}
                for(var e:events.events())log.record(e);
                if(phone.received()==0) log.fail("电话接通但未收到返回 RTP");
            }
        };
    }
}
