package com.shoefactory.assistant.controller;

import com.shoefactory.assistant.common.BusinessException;
import com.shoefactory.assistant.common.GlobalExceptionHandler;
import com.shoefactory.assistant.service.report.SizeSummaryRenderer;
import com.shoefactory.assistant.service.report.SizeSummaryReport;
import com.shoefactory.assistant.service.report.SizeSummaryService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.any;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class SizeSummaryControllerTest {
    SizeSummaryService service;
    SizeSummaryRenderer renderer;
    MockMvc mvc;
    @BeforeEach void setup() {
        service = mock(SizeSummaryService.class); renderer = mock(SizeSummaryRenderer.class);
        mvc = MockMvcBuilders.standaloneSetup(new SizeSummaryController(service, renderer))
                .setControllerAdvice(new GlobalExceptionHandler()).build();
    }
    @Test void returnsThePngAsAnAttachmentWithoutCachingIt() throws Exception {
        var report = new SizeSummaryReport("JCD-195-24-01", OffsetDateTime.parse("2026-11-22T12:00:00+08:00"),
                List.of(), List.of(), 1, 1, List.of(), List.of(), Map.of(), 5, null);
        byte[] bytes = new byte[]{(byte) 137, 80, 78, 71, 13, 10, 26, 10, 1};
        when(service.build(any())).thenReturn(report); when(renderer.render(report)).thenReturn(bytes);
        mvc.perform(post("/api/orders/styles/size-summary").contentType(MediaType.APPLICATION_JSON)
                .content("{\"developmentNo\":\"JCD-195-24-01\",\"detailIds\":[11]}"))
                .andExpect(status().isOk()).andExpect(content().contentType(MediaType.IMAGE_PNG))
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(header().exists("Content-Disposition")).andExpect(content().bytes(bytes));
    }
    @Test void returnsAReadableJsonErrorWhenASelectedDetailHasBeenShipped() throws Exception {
        when(service.build(any())).thenThrow(new BusinessException("选中的明细已有出货记录"));
        mvc.perform(post("/api/orders/styles/size-summary").contentType(MediaType.APPLICATION_JSON)
                .content("{\"developmentNo\":\"JCD-195-24-01\",\"detailIds\":[11]}"))
                .andExpect(status().isBadRequest()).andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.message").value("选中的明细已有出货记录"));
        verifyNoInteractions(renderer);
    }
}
