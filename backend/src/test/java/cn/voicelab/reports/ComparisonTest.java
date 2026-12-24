package cn.voicelab.reports;

import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class ComparisonTest {
    private static BatchSource.Batch data(String version,int a,int b){
        Map<String,BatchSource.Entry> rows=new LinkedHashMap<>();
        for(int n=0;n<2;n++){
            int wait=n==0?a:b;
            if(wait==-2)continue;
            var item=new BatchSource.Entry("r","s","题","USER","SINGLE","f"+n,1,"DONE","PASS",
                    true,true,List.of(wait),null,0,500,false,false,0,null,null,Map.of(),"i"+n,ReviewEvidence.NONE);
            rows.put(item.key(),item);
        }
        return new BatchSource.Batch(new BatchSource.Line("job",version),"job",version,"FIXED","DIRECT","v","line",500,0,rows);
    }
    @Test void missingAndEarlyCannotManufactureCommonLatency(){
        var report=Comparisons.compare(List.of(data("A",100,300),data("B",-2,200),data("C",120,-1)),
            new Comparisons.Gate(1,0,5,100,100,9999,null,null,"CONTENT","STRICT"),"");
        assertEquals(1,report.get("complete"));assertEquals(0,report.get("commonTurns"));
        for(var item:(List<?>)report.get("columns")){
            var column=(Map<?,?>)item;
            assertNull(column.get("p95"));assertNotEquals("通过",column.get("decision"));
        }
    }
}
