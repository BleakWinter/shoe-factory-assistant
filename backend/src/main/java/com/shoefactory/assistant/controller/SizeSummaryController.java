package com.shoefactory.assistant.controller;

import com.shoefactory.assistant.dto.SizeSummaryRequest;
import com.shoefactory.assistant.service.report.SizeSummaryRenderer;
import com.shoefactory.assistant.service.report.SizeSummaryService;
import jakarta.validation.Valid;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;

@RestController
@RequestMapping("/api/orders/styles")
public class SizeSummaryController {
    private final SizeSummaryService service;
    private final SizeSummaryRenderer renderer;

    public SizeSummaryController(SizeSummaryService service, SizeSummaryRenderer renderer) {
        this.service = service;
        this.renderer = renderer;
    }

    @PostMapping("/size-summary")
    public ResponseEntity<byte[]> generate(@Valid @RequestBody SizeSummaryRequest request) {
        var report = service.build(request);
        byte[] png = renderer.render(report);
        String filename = report.developmentNo() + "_未出货尺码汇总_" + report.generatedAt().toLocalDate() + ".png";
        return ResponseEntity.ok().contentType(MediaType.IMAGE_PNG)
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                        .filename(filename, StandardCharsets.UTF_8).build().toString()).body(png);
    }
}
