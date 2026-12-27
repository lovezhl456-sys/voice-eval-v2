package cn.voicelab.answers;

import cn.voicelab.common.Problem;
import java.util.List;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class GptConsentTest {
    @Test void oldOrUnsignedClientsCannotSubmitTextForExternalJudging(){
        var tasks=new AnswerTasks(null,null,null,null);
        var selection=new AnswerTasks.Selection(List.of("sample"),true,"sense");
        var request=new AnswerTasks.Submit(selection,"old-preview",false);
        var error=assertThrows(Problem.class,()->tasks.submit(request));
        assertTrue(error.getMessage().contains("GPT"));
    }
}
