package cn.voicelab.systems.probe;

import cn.voicelab.common.Problem;
import java.util.Set;
import java.util.regex.Pattern;
import static cn.voicelab.common.Problem.require;

/** 仅由登记修订和本机线路组成。旧电话分机、模型和远端 Contact 均无权改写目的地。 */
public record OutboundRoute(Address target,Line line,String lineRevision) {
    public record Line(String name,String bind,String advertise,int rtpPort,String caller,
                       int timeoutMs,int maxMs,int guardMs,String policy) {}
    public record Address(String id,int revision,String name,String environment,String ip,int port,String extension,
                          String protocol,String codec,String mediaIp,boolean enabled,String uri,String lineRevision) {}
    public record Fields(String name,String environment,String ip,Integer port,String extension,String protocol,
                         String codec,String mediaIp,boolean enabled,String uri,Integer baseRevision,String lineRevision) {}
    public record Destination(String ip,int port,String extension,String uri) {}
    private static final Pattern SIP=Pattern.compile("(?i:sip):(?:([0-9A-Za-z*+_.-]{1,40})@)?([0-9.]+):([0-9]{1,5})");

    private static String clean(String s){return s==null?"":s.strip();}
    public static String ipv4(String raw,String label){
        String ip=clean(raw);
        String[] parts=ip.split("\\.",-1);
        require(parts.length==4,label+"须为固定 IPv4 单播地址");
        for(String s:parts)require(s.matches("0|[1-9][0-9]{0,2}")&&Integer.parseInt(s)<=255,label+"含无效数字");
        int first=Integer.parseInt(parts[0]);
        require(first>0&&first<224,label+"不允许未指定、组播或广播地址");
        return ip;
    }
    public static Destination parse(String uri){
        var m=SIP.matcher(clean(uri));
        require(m.matches(),"SIP 地址须为 sip:[分机@]IPv4:端口，不接受密码、参数或路由头");
        return destination(m.group(2),Integer.valueOf(m.group(3)),m.group(1));
    }
    public static Destination destination(String raw,Integer port,String user){
        String ip=ipv4(raw,"目标 IP"),ext=clean(user);
        require(port!=null&&port>0&&port<=65535,"端口须为 1–65535 的整数");
        require(ext.matches("[0-9A-Za-z*+_.-]{0,40}"),"分机只能包含数字、字母和 * + _ . -，最多 40 个字符");
        return new Destination(ip,port,ext,"sip:"+(ext.isEmpty()?"":ext+"@")+ip+":"+port);
    }
    public static Address normalize(String id,int revision,Fields f,String lineRevision){
        require(f!=null,"请填写地址");
        var d=clean(f.uri).isEmpty()?destination(f.ip,f.port,f.extension):parse(f.uri);
        if(!clean(f.uri).isEmpty()&&(!clean(f.ip).isBlank()||f.port!=null||!clean(f.extension).isBlank()))
            require(d.equals(destination(f.ip,f.port,f.extension)),"SIP 地址与分字段不一致，请重新拆分核对");
        String proto=clean(f.protocol),codec=clean(f.codec);
        require(Set.of("SIP_UDP","SIP_TCP","SIP_TLS","DIRECT").contains(proto),"请选择接入协议");
        require(Set.of("PCMA","PCMU","OPUS").contains(codec),"请选择音频编码");
        String media=clean(f.mediaIp).isEmpty()?d.ip:ipv4(f.mediaIp,"允许的媒体 IP");
        return new Address(id,revision,Problem.label(f.name,100,"系统名称"),
                clean(f.environment).isEmpty()?"测试":Problem.label(f.environment,48,"环境"),d.ip,d.port,d.extension,
                proto,codec,media,f.enabled,d.uri,lineRevision);
    }
    public int payload(){return target.codec.equals("PCMA")?8:0;}
}
