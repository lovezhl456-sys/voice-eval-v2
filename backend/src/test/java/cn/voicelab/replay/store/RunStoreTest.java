package cn.voicelab.replay.store;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class RunStoreTest {
    @Test void G03_interruptedQueueNeverCountsAsStarted(){
        assertTrue(RunStore.executed(null,"DONE","PASSED"));
        assertTrue(RunStore.executed(null,"INTERRUPTED","INTERRUPTED"));
        assertFalse(RunStore.executed(null,"INTERRUPTED","NOT_TESTED"));
        assertFalse(RunStore.executed(null,"SKIPPED","NOT_TESTED"));
        assertFalse(RunStore.executed(null,"CANCELLED","CANCELLED"));
        assertTrue(RunStore.executed("2026-12-29T16:00:00Z","CANCELLED","CANCELLED"));
        assertFalse(RunStore.executed(null,"QUEUED","WAITING"));
    }
}
