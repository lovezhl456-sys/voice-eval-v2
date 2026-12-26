package cn.voicelab.answers;

import cn.voicelab.answers.AnswerSources.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;

/** 有界缓存只存声音测量和不可变轨道引用，不持有 PCM、用户文字或复核结果。 */
final class VerifiedSignals {
    private final JdbcTemplate db;
    VerifiedSignals(JdbcTemplate db){this.db=db;}

    // 键覆盖 RecordedTracks 校验的全部输入。每次重读授权、观察窗、语种、判据和复核记录。
    private record Tracks(String caller,String assistant,int duration,List<String> clips,int clipMs){
        static Tracks key(Input x){
            if(x==null||!x.permitted()||!"DONE".equals(x.status())||x.caller()==null||x.assistant()==null)return null;
            return new Tracks(x.caller(),x.assistant(),x.durationMs(),x.spec().clips(),x.spec().durationMs());
        }
    }
    private final Map<Tracks,Measurement> cache=Collections.synchronizedMap(new LinkedHashMap<>(256,.75f,true){
        @Override protected boolean removeEldestEntry(Map.Entry<Tracks,Measurement> e){return size()>1024;}
    });
    Map<String,Measurement> verified(Collection<Input> inputs){
        var hits=new HashMap<Tracks,Measurement>();
        Set<String> keys=new HashSet<>();
        for(Input x:inputs){
            var key=Tracks.key(x);
            if(key==null)continue;
            var signal=cache.get(key);
            if(signal!=null){
                hits.put(key,signal);
                keys.add(key.caller());keys.add(key.assistant());
            }
        }
        if(keys.isEmpty())return Map.of();
        // 由数据库在本次读视图内核对原字节，避免重复传输 WAV。缺轨或损坏仍走原检查并报告缺证。
        var valid=new HashSet<>(db.queryForList("SELECT id FROM vl_audio WHERE id IN ("+
                String.join(",",Collections.nCopies(keys.size(),"?"))+") AND SHA2(wav,256)=id",String.class,keys.toArray()));
        var verified=new HashMap<String,Measurement>();
        for(Input x:inputs){
            var key=Tracks.key(x);
            if(hits.containsKey(key)&&valid.contains(key.caller())&&valid.contains(key.assistant()))
                verified.put(x.id(),hits.get(key));
        }
        return verified;
    }

    void remember(Input input,Scan scan){
        var key=Tracks.key(input);
        if(key!=null&&!scan.evidence().isBlank())
            cache.put(key,new Measurement(scan.customer(),scan.assistant()));
    }
}
