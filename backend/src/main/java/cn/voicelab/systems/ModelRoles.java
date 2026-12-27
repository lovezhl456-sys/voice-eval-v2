package cn.voicelab.systems;

import cn.voicelab.common.*;
import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.net.*;
import java.net.http.*;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import static cn.voicelab.common.Problem.require;

@Service
public class ModelRoles {
    public record Config(String endpoint,String model,String keyRef,BigDecimal reserve){}
    public record Role(String id,String kind,String name,String revision,Config config,boolean enabled){}
    private final JdbcTemplate db;
    private final Targets targets;
    private final Connections connections;
    public ModelRoles(JdbcTemplate db,Targets targets,Connections connections){
        this.db=db;this.targets=targets;this.connections=connections;
    }
    public List<Role> list(){
        return db.query("SELECT * FROM vl_role ORDER BY created DESC",(rs,n)->new Role(rs.getString("id"),
            rs.getString("kind"),rs.getString("name"),rs.getString("revision"),Json.read(rs.getString("config"),Config.class),rs.getBoolean("enabled")));
    }
    private void validate(Config c){
        require(c!=null&&c.endpoint()!=null&&c.model()!=null&&c.keyRef()!=null,"请填写模型配置");
        targets.endpoint(c.endpoint());
        Problem.label(c.model(),100,"模型名");
        require(c.reserve()!=null&&c.reserve().signum()>=0&&c.reserve().scale()<=6&&
            c.reserve().compareTo(BigDecimal.valueOf(1000))<=0,"请核对单次预算");
        if(c.endpoint().startsWith("https:"))require(c.reserve().signum()>0,"外部模型应预留费用");
        if(!c.keyRef().isBlank()){
            require(c.keyRef().matches("VOICE_KEY_[A-Z0-9_]{1,48}"),"请使用服务端 VOICE_KEY_ 环境变量名");
            require(!Objects.toString(System.getenv(c.keyRef()),"").isBlank(),"未配置对应凭据");
        }
    }
    public Role get(String id,String kind){
        var role=list().stream().filter(r->r.id().equals(id)&&r.kind().equals(kind)&&r.enabled()).findFirst()
            .orElseThrow(()->new Problem("模型角色不可用，请检查版本"));
        validate(role.config());return role;
    }
    public Role create(Role input){
        require(Set.of("POLICY","JUDGE").contains(input.kind()),"请选择客户策略或录音裁判");
        validate(input.config());
        String id=UUID.randomUUID().toString();
        db.update("INSERT INTO vl_role(id,kind,name,revision,config) VALUES(?,?,?,?,?)",id,input.kind(),
            Problem.label(input.name(),100,"名称"),Problem.label(input.revision(),60,"版本"),Json.write(input.config()));
        return get(id,input.kind());
    }
    public void enable(String id,boolean enabled){
        require(db.update("UPDATE vl_role SET enabled=? WHERE id=?",enabled,id)==1,"未找到模型版本");
    }
    public JsonNode invoke(Role role,Map<String,Object> data)throws Exception{
        var c=role.config();
        validate(c);
        var message=new LinkedHashMap<>(data);
        message.put("model",c.model());message.put("role",role.kind());message.put("usd_limit",c.reserve());
        var builder=HttpRequest.newBuilder(URI.create(c.endpoint())).timeout(Duration.ofSeconds(35))
                .header("Content-Type","application/json");
        if(!c.keyRef().isBlank())builder.header("Authorization","Bearer "+System.getenv(c.keyRef()));
        var response=HttpSpeech.CLIENT.send(builder.POST(HttpRequest.BodyPublishers.ofString(Json.write(message))).build(),
                HttpResponse.BodyHandlers.ofInputStream());
        try(var in=response.body()){
            require(response.statusCode()==200,"角色接口返回 HTTP "+response.statusCode());
            byte[] body=in.readNBytes(262145);
            require(body.length<=262144,"角色接口结果过大");
            var value=Json.parse(new String(body,StandardCharsets.UTF_8));
            require(value.isObject(),"角色接口缺少有效结果");return value;
        }
    }
    public List<Map<String,Object>> checks(){
        return db.queryForList("""
            SELECT t.id,p.status,p.checked,(SELECT COUNT(*) FROM vl_run r WHERE r.target_id=t.id
            AND r.status='DONE' AND r.reused_id IS NULL) completed FROM vl_target t LEFT JOIN vl_probe p ON p.target_id=t.id
            UNION ALL SELECT r.id,p.status,p.checked,0 FROM vl_role r LEFT JOIN vl_probe p ON p.target_id=r.id
            """);
    }
    public Object probe(String id)throws Exception{
        String note="服务端地址可连接";
        try{
            var role=list().stream().filter(r->r.id().equals(id)).findFirst();
            if(role.isPresent()){
                var c=get(id,role.get().kind()).config();
                reachable(c.endpoint());
            }else{
                var t=targets.get(id);targets.check(t);
                switch(t.kind()){
                    case "CASCADE" -> {
                        if(LocalCascade.matches(t.config())){
                            var version=new LocalCascade().pin();
                            note="已核对本机识别与合成、GPT 文字回答，配置 v"+version+"，未发送录音或测试推理";
                        }else{reachable(t.config().asr());reachable(t.config().answer());reachable(t.config().tts());}
                    }
                    case "WAV","STREAM" -> reachable(t.config().answer());
                    case "FISH" -> {connections.probe(t);note="网关策略已就绪";}
                    case "LOCAL_ASR" -> {targets.probeLocal(t);note="本机识别器版本一致，未发送录音";}
                    case "SIP" -> note="已校验固定分机，未拨号";
                    default -> note="本机回声可用";
                }
            }
        }catch(Exception ex){note="未连通，请检查服务与配置";}
        db.update("""
             INSERT INTO vl_probe(target_id,status) VALUES(?,?) ON DUPLICATE KEY UPDATE status=?,checked=NOW(3)
             """,id,note,note);
        return Map.of("message",note);
    }
    private void reachable(String endpoint)throws Exception{
        var url=URI.create(endpoint);
        try(Socket socket=new Socket()){
            socket.connect(new InetSocketAddress(url.getHost(),url.getPort()>0?url.getPort():443),2500);
        }
    }
}
