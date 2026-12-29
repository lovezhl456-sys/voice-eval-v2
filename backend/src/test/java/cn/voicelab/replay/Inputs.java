package cn.voicelab.replay;

import cn.voicelab.replay.model.Scene;
import java.util.*;
import static cn.voicelab.replay.model.Scene.*;
import static cn.voicelab.replay.model.Scene.Kind.*;
import static cn.voicelab.replay.model.Scene.Phase.*;

final class Inputs {
    private Inputs(){}
    static Event act(int order,int frame,Phase phase,Kind kind,int owner){
        return new Event(order,frame,phase,kind,owner,1,List.of(),false,false);
    }
    static Event pcm(int order,int frame,int owner,int n,int level){
        return new Event(order,frame,BEFORE,AUDIO,owner,1,List.of(new Signal(n,level,0,0)),false,false);
    }
    static Scene scene(Protocol protocol,int frames,Event... input){
        return new Scene(1,1,protocol,"audio-9.2",Stop.WINDOW,frames,0,734071,List.of(input),List.of());
    }
    static Scene three(boolean early){
        return scene(Protocol.STREAM,3,act(1,0,BEFORE,START,1),pcm(2,0,1,480,1400),
                pcm(3,early?0:1,1,480,1500),pcm(4,2,1,480,1600),act(5,2,BEFORE,DONE,1));
    }
    static Scene cancelled(Phase when){
        return scene(Protocol.STREAM,1,act(1,0,BEFORE,START,1),pcm(2,0,1,480,1400),pcm(3,0,1,480,1500),
                act(4,0,when,CANCEL,1));
    }
    static Scene alter(Scene s,Fault... changes){
        return new Scene(s.version(),s.generator(),s.protocol(),s.rules(),s.stop(),s.frames(),s.cueMs(),s.seed(),s.events(),List.of(changes));
    }
    static Fault fault(Effect effect,int first,int last,int amount){
        return new Fault(1,effect,1,first,last,0,2,BEFORE,amount,100);
    }
}
