package cn.voicelab.control;

import java.util.List;
import java.util.function.Consumer;

public interface Speech {
    record Message(String role,String text) {}
    record Reply(String heard,String text,short[] voice) {}
    Reply respond(short[] speech,List<Message> history,String instruction,Consumer<Timeline.Event> progress)
            throws Exception;
}
