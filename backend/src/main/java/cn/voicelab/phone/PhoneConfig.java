package cn.voicelab.phone;

import org.springframework.boot.context.properties.ConfigurationProperties;
import cn.voicelab.common.Problem;
import java.net.InetAddress;

@ConfigurationProperties("voice.sip")
public record PhoneConfig(int port, String bind, String advertise, String peer, int rtpStart, String dial, String extension) {
    public PhoneConfig {
        Problem.require(port>=1024 && port<=65535 && rtpStart>=1024 && rtpStart<=65530 && rtpStart%2==0,
                "请检查 SIP 和 RTP 端口");
        Problem.require(extension.matches("[0-9]{2,16}"),"请检查 SIP 分机号");
        for(String address:new String[]{bind,advertise,peer}) {
            try {
                Problem.require(address.matches("[0-9.]{7,15}") && address.equals(InetAddress.getByName(address).getHostAddress()),"SIP 需配置固定 IPv4 地址");
            } catch(Exception ex){throw new Problem("SIP 地址无效");}
        }
        if(!dial.isBlank()) {
            String[] parts=dial.split("[@:]");
            Problem.require(parts.length==3 && parts[0].matches("[0-9]{2,16}") && parts[1].equals(peer)
                    && parts[2].matches("[0-9]{4,5}") && Integer.parseInt(parts[2])>=1024 && Integer.parseInt(parts[2])<=65535,
                    "测试分机必须属于已授权的固定 SIP 对端");
        }
    }
}
