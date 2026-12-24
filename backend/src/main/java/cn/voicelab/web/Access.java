package cn.voicelab.web;

import cn.voicelab.common.Problem;
import jakarta.servlet.*;
import jakarta.servlet.http.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

@Component
public class Access extends OncePerRequestFilter {
    private final String origin;
    private final String manager;
    private final String csrf = UUID.randomUUID().toString();

    public Access(@Value("${voice.origin}") String origin, @Value("${voice.manager}") String manager) {
        this.origin = origin;
        this.manager = manager;
    }

    private boolean equal(String a, String b) {
        return b != null && MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
    }

    public boolean admin(HttpServletRequest request) {
        if (!manager.isBlank()) return equal(manager, request.getHeader("X-Voice-Admin"));
        return !proxied(request) && loopback(request);
    }

    public void requireAdmin(HttpServletRequest request) {
        if (!admin(request)) throw new Problem(403, "请在本实例的管理授权中验证后再操作");
    }

    public String token() { return csrf; }

    private boolean proxied(HttpServletRequest r) {
        return r.getHeader("Forwarded") != null || r.getHeader("X-Forwarded-Host") != null
                || r.getHeader("X-Forwarded-For") != null;
    }

    private boolean loopback(HttpServletRequest r) {
        return Set.of("127.0.0.1","0:0:0:0:0:0:0:1","::1").contains(r.getRemoteAddr());
    }

    @Override protected void doFilterInternal(HttpServletRequest r, HttpServletResponse s, FilterChain chain)
            throws ServletException, IOException {
        String host = r.getHeader("Host");
        String localOrigin = r.getScheme() + "://" + host;
        String from = r.getHeader("Origin");
        boolean direct = loopback(r) && !proxied(r) &&
                Set.of("127.0.0.1:" + r.getLocalPort(), "localhost:" + r.getLocalPort()).contains(host);
        boolean configured = !origin.isBlank() && (origin.equals(localOrigin) ||
                origin.equals("https://" + host) || origin.equals("http://" + r.getHeader("X-Forwarded-Host")) ||
                origin.equals("https://" + r.getHeader("X-Forwarded-Host")));
        boolean sameOrigin = (direct && (from == null || from.equals(localOrigin)))
                || (configured && (from == null || origin.equals(from)));
        boolean read = r.getMethod().equals("GET") || r.getMethod().equals("HEAD");
        if (!sameOrigin || "cross-site".equals(r.getHeader("Sec-Fetch-Site"))
                || (!read && (!r.getMethod().equals("POST") || !equal(csrf, r.getHeader("X-Voice-Token"))))) {
            s.setStatus(403);
            s.setContentType("application/json;charset=UTF-8");
            s.getWriter().write("{\"message\":\"来源或会话无效，请从当前实例刷新页面\"}");
            return;
        }
        s.setHeader("Content-Security-Policy","default-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
        s.setHeader("X-Content-Type-Options", "nosniff");
        s.setHeader("Referrer-Policy","same-origin");
        if (r.getRequestURI().contains("/api/")) s.setHeader("Cache-Control","private, no-store");
        chain.doFilter(r,s);
    }
}
