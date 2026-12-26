package cn.voicelab.jobs;

import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import static cn.voicelab.jobs.HoldoutAudit.Source;

/** 只读原轨与说话人代号。沿历史关联查同源，不把其他录音登记为本次投递。 */
final class SpeakerHistory {
    private final Map<String,Set<String>> tracks=new HashMap<>(),speakers=new HashMap<>();
    private final Set<String> nextTracks=new TreeSet<>(),nextSpeakers=new TreeSet<>();
    private final Map<String,Set<String>> spellings=new HashMap<>();

    private void add(String track,String who){
        if(track==null||track.isBlank()||who==null||who.isBlank())return;
        String key=PlayedOrigins.normalize(who);
        if(!tracks.containsKey(track))nextTracks.add(track);
        if(!speakers.containsKey(key))nextSpeakers.add(key);
        tracks.computeIfAbsent(track,k->new TreeSet<>()).add(key);
        speakers.computeIfAbsent(key,k->new TreeSet<>()).add(track);
    }
    private void load(JdbcTemplate db,boolean lock,boolean byTrack){
        var pending=byTrack?nextTracks:nextSpeakers;
        var names=new TreeSet<>(pending);
        if(!byTrack)for(var name:pending)names.addAll(spellings.getOrDefault(name,Set.of()));
        var keys=new ArrayList<>(names);
        for(int at=0;at<keys.size();at+=400){
            var chunk=keys.subList(at,Math.min(at+400,keys.size()));
            String column=byTrack?"source_track":"speaker_group";
            String sql="SELECT DISTINCT source_track,speaker_group FROM vl_annotation WHERE "+column+
                    " IN ("+String.join(",",Collections.nCopies(chunk.size(),"?"))+") AND speaker_group IS NOT NULL"+
                    (lock?" FOR SHARE":"");
            db.query(sql,r->{add(r.getString(1),r.getString(2));},chunk.toArray());
        }
        pending.clear();
    }
    static SpeakerHistory find(JdbcTemplate db,boolean lock,List<Source> sources){
        var history=new SpeakerHistory();
        for(var s:sources){
            if(s.track()!=null&&!s.track().isBlank())history.nextTracks.add(s.track());
            history.add(s.track(),s.speaker());
        }
        history.load(db,lock,true);
        if(history.nextSpeakers.isEmpty())return history;
        // 历史版本保留了原拼写。只读索引中的不同代号，避免 SQL TRIM 和 NFKC 的空格及合字差异。
        db.query("SELECT DISTINCT speaker_group FROM vl_annotation WHERE speaker_group IS NOT NULL",r->{
            String raw=r.getString(1),key=PlayedOrigins.normalize(raw);
            if(!raw.equals(key))history.spellings.computeIfAbsent(key,k->new TreeSet<>()).add(raw);
        });
        while(!history.nextSpeakers.isEmpty()){
            history.load(db,lock,false);
            history.load(db,lock,true);
        }
        return history;
    }

    // 同一轨上多个历史代号属于同一个连通分量。只为实际选取的轨道带回代号。
    List<Source> associated(List<Source> original){
        var expanded=new ArrayList<>(original);
        var byTrack=new HashMap<String,Set<String>>();
        for(var s:original){
            if(!tracks.containsKey(s.track()))continue;
            Set<String> names=byTrack.get(s.track());
            if(names==null){
                names=new TreeSet<>();
                var queue=new ArrayDeque<String>();
                queue.add(s.track());
                while(!queue.isEmpty()){
                    var next=queue.remove();
                    if(byTrack.putIfAbsent(next,names)!=null)continue;
                    for(var who:tracks.get(next))if(names.add(who))queue.addAll(speakers.get(who));
                }
            }
            for(var name:names)if(!name.equals(PlayedOrigins.normalize(s.speaker())))
                expanded.add(new Source(s.sample(),s.track(),name));
        }
        return expanded;
    }

    // 补登记可能晚于原轨的首次回放。历史只登记了轨道键时，也要阻止代号被再用作首测。
    void includePlayedTracks(JdbcTemplate db,String job,Set<String> earlier){
        var keys=tracks.keySet().stream().sorted().map(k->"t:"+k).toList();
        for(int at=0;at<keys.size();at+=400){
            var chunk=keys.subList(at,Math.min(at+400,keys.size()));
            var params=new ArrayList<>(chunk);
            if(job!=null)params.add(job);
            String sql="SELECT origin_key FROM vl_played_origin WHERE origin_key IN ("+
                    String.join(",",Collections.nCopies(chunk.size(),"?"))+")"+(job==null?"":" AND first_job<>? FOR SHARE");
            db.query(sql,r->{
                var track=r.getString(1).substring(2);
                for(var name:tracks.getOrDefault(track,Set.of()))earlier.add(PlayedOrigins.speakerKey(name));
            },params.toArray());
        }
    }
}
