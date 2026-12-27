package cn.voicelab.systems;

import cn.voicelab.common.*;
import java.math.BigDecimal;
import java.net.URI;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

@Service
public class Targets {
    public record Input(String name, String revision, String kind, Target.Config config) {}
    private final JdbcTemplate db;
    private final Set<String> trusted;
    private final String dial;
    private final LocalRecognition recognition;

    public Targets(JdbcTemplate db,@Value("${voice.trusted}") String trusted,@Value("${voice.sip.dial}") String dial,
                   LocalRecognition recognition) {
        this.recognition=recognition;
        this.db=db;
        this.dial=dial;
        this.trusted=new HashSet<>(Arrays.asList(trusted.split(",")));
    }

    private List<Target> select(String sql, Object... args) {
        return db.query("SELECT * FROM vl_target "+sql,(r,n)->new Target(r.getString("id"),r.getString("name"),
                r.getString("revision"),r.getString("kind"),Json.read(r.getString("config"), Target.Config.class),
                r.getBoolean("enabled")),args);
    }

    public List<Target> list() { return select("ORDER BY enabled DESC,created DESC"); }
    public Target get(String id) {
        if (id.startsWith("demo-")) return Target.demo(id);
        var rows = select("WHERE id=?",id);
        if (rows.isEmpty()) throw new Problem(404,"被测系统不存在");
        return rows.get(0);
    }

    public void check(Target t) {
        require(t.enabled(), "系统已停用，请选择可用版本");
        var c=t.config();
        switch (t.kind()) {
            case "ECHO","DEMO" -> {}
            case "LOCAL_ASR" -> {
                LocalRecognition.configuration(c);
                require(recognition.available(),"本机识别器未连接，请检查离线处理器");
            }
            case "WAV" -> endpoint(c.answer());
            case "STREAM" -> {
                require(c.answer().matches("tcp://127[.]0[.]0[.]1:[0-9]{4,5}"),"流式适配器地址格式为 tcp://127.0.0.1:端口");
                int port=URI.create(c.answer()).getPort();
                require(port>=1024 && port<=65535 && Set.of("native","agent").contains(c.model()),
                        "请检查流式端口和角色");
                if (t.gptLive()||t.gptPhone()) {
                    var reserve=new BigDecimal(t.gptLive()?"0.45":"0.05");
                    require("agent".equals(c.model()) && c.reserve()!=null&&reserve.compareTo(c.reserve())==0,
                            "GPT 双路线需选择智能体角色和登记的单通预留 "+reserve+" 美元");
                }
            }
            case "CASCADE" -> {
                if(LocalCascade.matches(c)) LocalCascade.validate(c);
                else { endpoint(c.asr()); endpoint(c.answer()); endpoint(c.tts()); }
            }
            case "FISH" -> {
                require(Set.of("fish","fish_end","native","amphion","gated","gated_yield","gated_resume","gated_focus").contains(c.model()),
                        "请选择受支持的策略");
                endpoint(c.answer());
                require(URI.create(c.answer()).getHost().equals("127.0.0.1"), "模型网关需在本机");
            }
            case "SIP" -> require(!dial.isBlank(),"管理员还没有配置允许呼叫的 SIP 测试分机");
            default -> throw new Problem("未知的接入方式");
        }
        if (!c.keyRef().isBlank()) {
            require(c.keyRef().matches("VOICE_KEY_[A-Z0-9_]{1,48}"),"只接受 VOICE_KEY_ 开头的环境变量名");
            require(System.getenv(c.keyRef())!=null && !System.getenv(c.keyRef()).isBlank(),"服务端尚未配置指定的凭据");
        }
    }

    void endpoint(String url) {
        require(url.length()<=320,"服务地址过长");
        URI uri;
        try {uri=URI.create(url);} catch (IllegalArgumentException e) {throw new Problem("服务地址无效");}
        require(uri.getHost()!=null && uri.getUserInfo()==null && uri.getRawQuery()==null && uri.getFragment()==null,
                "地址需包含主机和路径，不能含密钥、查询参数或片段");
        boolean local=uri.getHost().equals("127.0.0.1") && uri.getPort()>=1024 && uri.getPort()<=65535;
        require(!local||uri.getPort()!=8790,"本机模型网关仅允许使用完整的级联预设");
        String origin=uri.getScheme()+"://"+uri.getRawAuthority();
        require((local && uri.getScheme().equals("http")) ||
                ("https".equals(uri.getScheme()) && trusted.contains(origin)),
                "仅允许本机 127.0.0.1 的非特权端口，或管理员已登记的 HTTPS 服务");
    }

    private static String field(String value,int limit) {
        if (value==null || value.isBlank()) return "";
        return Problem.label(value,limit,"配置项");
    }

    public Target register(Input input) {
        var c=input.config();
        require(c!=null && input.kind()!=null && !Set.of("DEMO","LOCAL_ASR").contains(input.kind()),"请使用对应的接入方式登记版本");
        require(c.silenceMs()>=120 && c.silenceMs()<=3000 && c.interruptMs()>=40 && c.interruptMs()<=1200,
                "句末静音需 120–3000 ms，插话确认需 40–1200 ms");
        require(c.threshold()>=20 && c.threshold()<=5000 && c.latencyMs()>=0 && c.latencyMs()<=6000,"请检查语音阈值和播放延时");
        BigDecimal fee=c.reserve()==null?BigDecimal.ZERO:c.reserve();
        require(fee.signum()>=0 && fee.compareTo(BigDecimal.valueOf(1000))<=0 && fee.scale()<=6,"单通预留金额需为 0–1000，最多 6 位小数");
        boolean cascade=input.kind().equals("CASCADE");
        boolean net=cascade || input.kind().equals("WAV") || input.kind().equals("FISH");
        var config = new Target.Config(cascade?field(c.asr(),320):"",net||input.kind().equals("STREAM")?field(c.answer(),320):"",
                cascade?field(c.tts(),320):"",field(c.model(),100),field(c.voice(),60),
                net?field(c.keyRef(),60):"",c.silenceMs(),c.interruptMs(),c.threshold(),c.latencyMs(),fee,cascade && c.semantic(),cascade && c.semantic() && c.prefetch());
        if (List.of(config.asr(),config.answer(),config.tts()).stream().anyMatch(u->u.startsWith("https:")))
            require(fee.signum()>0,"外部 HTTPS 服务须设置单通费用预留");
        var t=new Target(UUID.randomUUID().toString(),Problem.label(input.name(),90,"系统名称"),
                Problem.label(input.revision(),48,"版本"),input.kind(),config,true);
        check(t);
        db.update("INSERT INTO vl_target(id,name,revision,kind,config) VALUES(?,?,?,?,?)",
                t.id(),t.name(),t.revision(),t.kind(),Json.write(config));
        return t;
    }

    public boolean localAvailable(){return recognition.available();}
    public List<LocalRecognition.Profile> localProfiles(){return recognition.profiles();}
    public void probeLocal(Target target){
        require(target.localAsr(),"请选本机识别器");
        recognition.verify(target.config().model(),target.config().asr());
    }
    public record LocalRequest(String model,String digest){}
    public Target local(LocalRequest request){
        require(request!=null&&request.model()!=null&&LocalRecognition.MODELS.contains(request.model())
                &&request.digest()!=null&&request.digest().matches("[0-9a-f]{64}"),"请先读取并选择本机识别器");
        var profile=recognition.verify(request.model(),request.digest());
        var config=new Target.Config(profile.digest(),"","",profile.model(),"","",400,120,160,0,BigDecimal.ZERO);
        db.update("""
             INSERT INTO vl_target(id,name,revision,kind,config) VALUES(?,?,?,'LOCAL_ASR',?)
             ON DUPLICATE KEY UPDATE id=id
             """,UUID.randomUUID().toString(),profile.name(),profile.revision(),Json.write(config));
        var t=select("WHERE name=? AND revision=?",profile.name(),profile.revision()).getFirst();
        require(t.localAsr()&&config.asr().equals(t.config().asr())&&config.model().equals(t.config().model()),
                "同名版本已有不同配置，请核对原系统");
        check(t);
        return t;
    }

    public Target enable(String id,boolean enabled) {
        require(db.update("UPDATE vl_target SET enabled=? WHERE id=?",enabled,id)>0,"未找到系统");
        return get(id);
    }

    public Map<String,Object> view(Target target,boolean admin) {
        var t=new LinkedHashMap<String,Object>();
        t.put("id",target.id()); t.put("name",target.name()); t.put("revision",target.revision());
        t.put("kind",target.kind()); t.put("enabled",target.enabled()); t.put("modes",target.modes());
        t.put("external",target.external()); t.put("reserve",target.config().reserve());
        if(target.gptPhone()) t.put("voiceRoute","JAVA_ATD");
        if(target.gptLive()) t.put("voiceRoute","GPT_LIVE");
        if(admin) t.put("config",target.config());
        return t;
    }
}
