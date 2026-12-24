package cn.voicelab.library;

import java.util.List;

public record Sample(String id, String title, String mode, String fingerprint, Spec spec,
                     String source, Integer originalNo) {
    public record Spec(List<String> clips, String expected, String instruction, int afterMs,
                       int durationMs, String wire, String rule) {}
}
