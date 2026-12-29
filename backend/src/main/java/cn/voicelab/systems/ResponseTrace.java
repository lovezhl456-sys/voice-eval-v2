package cn.voicelab.systems;

import cn.voicelab.control.TraceLog;
import java.util.HashMap;
import java.util.Map;

// 只用服务端的回答 ID 在本通内找回代次。缺 ID 不推断，绝不把原始 ID、内容或用量带入时序。
final class ResponseTrace {
    private static final class Reply {
        private final TraceLog.Generation owner;
        private boolean started,firstText,firstAudio,ended,late;
        Reply(TraceLog.Generation owner){this.owner=owner;}
    }
    private final TraceLog log;
    private final String source;
    private final Map<String,Reply> known=new HashMap<>();
    private Reply anonymous=new Reply(null);
    ResponseTrace(TraceLog log,String source){this.log=log;this.source=source;}

    private Reply lookup(String id,boolean started){
        if(id==null||id.isBlank()||id.length()>256)return anonymous;
        var found=known.get(id);
        if(found!=null)return found;
        if(known.size()>=128)return anonymous;
        // 如果上游略过开始通知，只能确定这些包属于同一代，不能证明是当前话轮发起。
        var reply=new Reply(started?log.next():log.unanchored());
        known.put(id,reply);
        return reply;
    }
    void start(String id){
        var reply=lookup(id,true);
        // 没有编号也可能明确上报多次开始。只重置本轮首包标记，不凭顺序合成代次。
        if(reply==anonymous)reply=anonymous=new Reply(null);
        if(!late(reply,"response")&&!reply.started){
            reply.started=true;
            log.media(reply.owner,"response","start",source);
        }
    }
    void text(String id,String delta){
        if(delta.isBlank())return;
        var reply=lookup(id,false);
        if(!late(reply,"llm")&&!reply.firstText){
            reply.firstText=true;
            log.media(reply.owner,"llm","first_delta",source);
        }
    }
    TraceLog.Generation audio(String id){
        var reply=lookup(id,false);
        // 已入队的旧包保留原归属。结束后才到的包只留迟到证据，禁止补算为该代首声。
        if(late(reply,"response"))return null;
        if(!reply.firstAudio){
            reply.firstAudio=true;
            log.media(reply.owner,"response","first_chunk",source);
        }
        return reply.owner;
    }
    void release(String id){
        var reply=lookup(id,false);
        if(!late(reply,"playback"))log.media(reply.owner,"playback","release",source);
    }
    TraceLog.Generation cancel(String id){
        var reply=lookup(id,false);
        log.cancel(reply.owner,source);
        return reply.owner;
    }
    void done(String id){
        var reply=lookup(id,false);
        if(!late(reply,"response"))log.media(reply.owner,"response","end",source);
        if(reply!=anonymous)reply.ended=true;
    }
    private boolean late(Reply reply,String stage){
        if(!reply.ended&&(reply.owner==null||!reply.owner.cancelled()))return false;
        if(!reply.late){
            reply.late=true;
            log.late(reply.owner,stage,source);
        }
        return true;
    }
}
