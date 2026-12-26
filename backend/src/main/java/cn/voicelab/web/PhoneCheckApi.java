package cn.voicelab.web;

import cn.voicelab.phone.PhoneChecks;
import cn.voicelab.phone.PhoneRecords;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/phone/check")
public final class PhoneCheckApi {
    private final Access access;
    private final PhoneRecords records;

    public PhoneCheckApi(Access access,PhoneRecords records){
        this.access=access;
        this.records=records;
    }

    @PostMapping public PhoneChecks.Result run(HttpServletRequest request){
        access.requireAdmin(request);
        return PhoneChecks.run();
    }

    @GetMapping("/calls")
    public List<PhoneRecords.Call> calls(@RequestParam(defaultValue="0") int page,HttpServletRequest request){
        access.requireAdmin(request);
        return records.page(page);
    }
}
