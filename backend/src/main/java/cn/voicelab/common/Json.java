package cn.voicelab.common;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

public final class Json {
    public static final ObjectMapper MAPPER = new ObjectMapper().findAndRegisterModules();
    private Json() {}

    public static String write(Object x) {
        try { return MAPPER.writeValueAsString(x); }
        catch (JsonProcessingException e) { throw new IllegalStateException(e); }
    }

    public static <T> T read(String data, Class<T> type) {
        try { return MAPPER.readValue(data, type); }
        catch (JsonProcessingException e) { throw new Problem("记录格式错误，请检查文件或协议版本"); }
    }

    public static JsonNode parse(String data) { return read(data, JsonNode.class); }

    public static String hash(byte[] data) {
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data)); }
        catch (NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }

    public static String digest(Object x) { return hash(write(x).getBytes(java.nio.charset.StandardCharsets.UTF_8)); }
}
