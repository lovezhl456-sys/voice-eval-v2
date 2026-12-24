package cn.voicelab.web;

import cn.voicelab.common.Problem;
import java.util.Map;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.multipart.MultipartException;

@RestControllerAdvice
public class Errors {
    @ExceptionHandler(Problem.class)
    ResponseEntity<?> problem(Problem e) {
        return ResponseEntity.status(e.status).body(Map.of("message", e.getMessage()));
    }

    @ExceptionHandler(DuplicateKeyException.class)
    ResponseEntity<?> conflict() {
        return ResponseEntity.status(409).body(Map.of("message","已存在相同记录，请更改版本名或刷新列表"));
    }

    @ExceptionHandler({HttpMessageNotReadableException.class, MissingServletRequestParameterException.class})
    ResponseEntity<?> invalid() {
        return ResponseEntity.badRequest().body(Map.of("message","请求内容缺失或格式有误"));
    }

    @ExceptionHandler(MultipartException.class)
    ResponseEntity<?> upload() {
        return ResponseEntity.badRequest().body(Map.of("message","录音不完整或过大，每份文件最多 16 MB"));
    }
}
