package cn.voicelab.replay.store;

import java.io.*;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import org.springframework.boot.system.ApplicationHome;

/** 运行包身份来自当前进程，客户端只能校验，不能自报为其他构建。 */
public record BuildInfo(String version,String digest,String origin,int engine,String java,String platform) {
    public static final BuildInfo CURRENT=identify();
    private static BuildInfo identify(){
        try{
            var jar=new ApplicationHome(BuildInfo.class).getSource();
            String version=BuildInfo.class.getPackage().getImplementationVersion();
            String origin="JAR";
            MessageDigest md=MessageDigest.getInstance("SHA-256");
            if(jar!=null&&jar.isFile()){
                try(var in=new BufferedInputStream(new FileInputStream(jar))){
                    byte[] buf=new byte[65536];int n;
                    while((n=in.read(buf))!=-1)md.update(buf,0,n);
                }
            }else{
                origin="CLASSES";version="development";
                for(String c:List.of("replay/engine/VirtualReplay","evaluation/Playback","systems/Downlink","audio/PlayoutMeter")){
                    try(var in=BuildInfo.class.getResourceAsStream("/cn/voicelab/"+c+".class")){
                        if(in==null)throw new IOException("缺少媒体类");
                        md.update(in.readAllBytes());
                    }
                }
            }
            return new BuildInfo(version,HexFormat.of().formatHex(md.digest()),origin,1,
                    System.getProperty("java.version"),System.getProperty("os.name")+" "+System.getProperty("os.arch"));
        }catch(Exception e){throw new IllegalStateException("无法核对当前媒体运行版本",e);}
    }
}
