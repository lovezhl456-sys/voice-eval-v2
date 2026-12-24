package cn.voicelab.control;

import java.util.List;
import java.util.function.Consumer;

// 识别和回答分开，允许在确认句末前复核短句。服务端可提供句末概率，缺失时使用保守的文本规则。
public interface Recognition {
    record Segment(String text,Double endProbability){
        public boolean acknowledgment(){
            return text.strip().toLowerCase(java.util.Locale.ROOT).matches("(嗯+|哦+|啊+|唔+|嗯哼|对对|是的|uh huh|mhm|yeah)[，。,.!！ ]*");
        }
        public boolean unfinished(){
            if(endProbability!=null)return endProbability<0.6;
            return text.strip().matches("(?is).*(但是|然后|因为|还有|就是|我想|我要|改成|如果|[、，,]|\\b(and|but|because|if))$");
        }
    }
    Segment recognize(short[] voice)throws Exception;
    String answer(String text,List<Speech.Message> history,String instruction)throws Exception;
    short[] synthesize(String text)throws Exception;
}
