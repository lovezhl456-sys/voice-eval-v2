package cn.voicelab.reports.probe;
import java.util.Map;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class CallScopeTest {
    @Test void displayedIdsMatchOnlyLiteralPrefixes(){
        for(String q:new String[]{"Ab00f1","ab00f137"}){
            var input=CallScope.parse(Map.of("q",q),50);
            assertTrue(input.where().contains("id LIKE ?"));
            assertEquals(q.toLowerCase()+"%",input.args().get(4));
        }
        for(String q:new String[]{"ab00%1","ab00_1","ab00f","abcd0000-0000-0000-0000-000000000000"}){
            assertFalse(CallScope.parse(Map.of("q",q),50).where().contains(" LIKE "));
        }
    }
    @Test void displayPositionDoesNotChangeExportFilter(){
        var first=CallScope.parse(Map.of("q","efef00","upper","25","hasAudio","1"),28);
        var back=CallScope.parse(Map.of("hasAudio","1","upper","25","q","efef00","locate","source","fallback","32"),42);
        assertEquals(first.scope(),back.scope());
        assertEquals(first.args(),back.args());
        assertEquals(25,back.bound());
        assertEquals(32,back.fallback());
    }
}
