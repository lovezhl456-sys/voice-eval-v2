package cn.voicelab.web;

import cn.voicelab.common.Problem;
import cn.voicelab.phone.PhoneRecords;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import static org.junit.jupiter.api.Assertions.*;

class PhoneCheckApiTest {
    @Test void bothRoutesRequireAdminAndRejectInvalidPagesBeforeReading(){
        var api=new PhoneCheckApi(new Access("","synthetic-test-token"),new PhoneRecords(null));
        var request=new MockHttpServletRequest();
        assertThrows(Problem.class,()->api.run(request));
        assertThrows(Problem.class,()->api.calls(0,request));
        request.addHeader("X-Voice-Admin","synthetic-test-token");
        assertEquals(8,api.run(request).cases().size());
        assertThrows(Problem.class,()->api.calls(-1,request));
        assertThrows(Problem.class,()->api.calls(Integer.MAX_VALUE,request));
    }
}
