package cn.voicelab.common;

public final class Problem extends RuntimeException {
    public final int status;

    public Problem(String message) { this(400, message); }

    public Problem(int status, String message) {
        super(message);
        this.status = status;
    }

    public static void require(boolean ok, String message) {
        if (!ok) throw new Problem(message);
    }

    public static String label(String value, int limit, String field) {
        String clean = value == null ? "" : value.strip();
        require(!clean.isBlank() && clean.length() <= limit && clean.chars().noneMatch(Character::isISOControl),
                field + "须填写 1 至 " + limit + " 个字符");
        return clean;
    }

    public static String reason(Exception e) {
        return e instanceof Problem ? e.getMessage() : "运行异常，已停止当前通话";
    }
}
