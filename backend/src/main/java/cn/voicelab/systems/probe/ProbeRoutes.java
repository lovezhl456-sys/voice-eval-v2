package cn.voicelab.systems.probe;

import cn.voicelab.common.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Repository;
import static cn.voicelab.systems.probe.OutboundRoute.*;
import static cn.voicelab.common.Problem.require;

@Repository
public class ProbeRoutes {
    private final JdbcTemplate db;
    private final Set<String> allowed;
    private final ProbeLines lines;
    public ProbeRoutes(JdbcTemplate db,Line line,Set<String> allowedProbeEndpoints,
            @Value("${voice.probe.lines:}") String config){
        this.db=db;this.allowed=Set.copyOf(allowedProbeEndpoints);
        lines=new ProbeLines(line,config);
    }
    public record View(Address target,String blocked,int impacted) {}
    public Line line(){return lines.get(null);}
    public String revision(){return lines.revision(null);}
    public Map<String,Line> lines(){return lines.all();}
    public List<View> list(){
        return db.query("""
            SELECT a.address,(SELECT COUNT(*) FROM vl_probe_plan p WHERE p.target_id=t.id AND p.state='ACTIVE')
            FROM vl_probe_target t JOIN vl_probe_address a ON t.id=a.id AND t.revision=a.revision
            ORDER BY t.modified DESC,t.id
            """,(r,n)->{
                var address=Json.read(r.getString(1),Address.class);
                return new View(address,blocked(address),r.getInt(2));
            });
    }
    String blocked(Address a){
        var line=lines.get(a.lineRevision());
        if(line==null)return "出局线路已停用或发生变更，请重新选择并保存地址";
        if(!a.enabled())return "地址已停用";
        if(!a.protocol().equals("SIP_UDP"))return "当前线路仅支持 SIP/UDP 电话链路，请配置兼容网关";
        if(!Set.of("PCMA","PCMU").contains(a.codec()))return "未开通此编码，请使用 PCMA 或 PCMU";
        if(!allowed.contains(a.ip())&&!allowed.contains(a.ip()+":"+a.port()))return "目的 IP 或端口未获线路许可";
        if(!a.mediaIp().equals(a.ip())&&!allowed.contains(a.mediaIp()))return "独立媒体 IP 未获线路许可";
        if(line.advertise().equals("0.0.0.0"))return "未配置宣告地址";
        if((line.bind().startsWith("127.")||line.advertise().startsWith("127."))&&
                (!a.ip().startsWith("127.")||!a.mediaIp().startsWith("127.")))return "当前为回环线路，需配置可达的本机绑定及宣告地址";
        return "";
    }
    public Address current(String id,boolean lock){
        var rows=db.query("""
            SELECT a.address FROM vl_probe_target t JOIN vl_probe_address a
            ON t.id=a.id AND t.revision=a.revision WHERE t.id=?
            """+(lock?" FOR UPDATE":""),(r,n)->Json.read(r.getString(1),Address.class),id);
        if(rows.isEmpty())throw new Problem(404,"未找到拨测地址");
        return rows.getFirst();
    }
    public OutboundRoute resolve(String id,int version,String lineRevision,boolean lock,boolean executing){
        var a=current(id,lock);
        if(a.revision()!=version)throw new Problem(409,"地址已由 v"+version+" 更新至 v"+a.revision()+"，请核对 "+a.uri());
        var revision=lines.revision(a.lineRevision());
        var line=lines.get(revision);
        if(line==null||!revision.equals(lineRevision))throw new Problem(409,"出局线路已变更，请重新核对");
        String reason=blocked(a);
        require(!executing||reason.isEmpty(),reason);
        return new OutboundRoute(a,line,revision);
    }
    // 调用方同一短事务内撤销受影响的计划和排队请求。
    public Address save(String id,Fields fields){
        boolean create=id==null;
        String key=create?UUID.randomUUID().toString():id;
        var prior=create?null:current(key,true);
        int base=create?0:prior.revision();
        if(!create&&!Objects.equals(fields.baseRevision(),base))
            throw new Problem(409,"地址已有 v"+base+"，保留本页内容，请核对新版");
        String selected=lines.revision(prior!=null&&(fields.lineRevision()==null||fields.lineRevision().isBlank())?
                prior.lineRevision():fields.lineRevision());
        var line=lines.get(selected);
        if(line==null)throw new Problem(409,"所选线路已变更或停用，请重新选择");
        var result=normalize(key,base+1,fields,selected);
        archiveLine(selected,line);
        if(create)db.update("INSERT INTO vl_probe_target(id,revision) VALUES(?,1)",key);
        else db.update("UPDATE vl_probe_target SET revision=?,modified=NOW(3) WHERE id=?",base+1,key);
        db.update("INSERT INTO vl_probe_address(id,revision,address) VALUES(?,?,?)",key,base+1,Json.write(result));
        return result;
    }
    private void archiveLine(String revision,Line line){
        db.update("INSERT INTO vl_probe_line(revision,config) VALUES(?,?) ON DUPLICATE KEY UPDATE revision=revision",
                revision,Json.write(line));
    }
}
