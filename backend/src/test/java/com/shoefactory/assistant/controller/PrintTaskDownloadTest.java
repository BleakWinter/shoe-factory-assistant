package com.shoefactory.assistant.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.shoefactory.assistant.common.GlobalExceptionHandler;
import com.shoefactory.assistant.config.FileStorageProperties;
import com.shoefactory.assistant.entity.OrderSheetPrintTask;
import com.shoefactory.assistant.enums.PrintTaskStatus;
import com.shoefactory.assistant.mapper.OrderRecordMapper;
import com.shoefactory.assistant.mapper.OrderSheetPrintTaskMapper;
import com.shoefactory.assistant.service.PrintPreviewService;
import com.shoefactory.assistant.service.impl.PrintTaskServiceImpl;
import com.shoefactory.assistant.util.FileStorageUtil;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

class PrintTaskDownloadTest {

    @TempDir
    Path directory;

    final OrderSheetPrintTaskMapper tasks = mock(OrderSheetPrintTaskMapper.class);
    final OrderRecordMapper orders = mock(OrderRecordMapper.class);
    final PrintPreviewService previews = mock(PrintPreviewService.class);
    MockMvc mvc;
    Path archive;

    @BeforeEach
    void setUp() {
        archive = directory.resolve("archive");
        var properties = new FileStorageProperties();
        properties.setRootPath(archive.toString());
        var service = new PrintTaskServiceImpl(
            tasks,
            orders,
            previews,
            new FileStorageUtil(properties)
        );
        mvc = MockMvcBuilders.standaloneSetup(new PrintTaskController(service))
            .setControllerAdvice(new GlobalExceptionHandler())
            .build();
    }

    OrderSheetPrintTask task(long id, String name, Path file, int status) {
        var task = new OrderSheetPrintTask();
        task.setId(id);
        task.setOrderId(id + 100);
        task.setPrintType(1);
        task.setStatus(status);
        task.setOriginalFileName(name);
        task.setOriginalFilePath(file == null ? null : file.toString());
        task.setPrintCount(3);
        when(tasks.selectById(id)).thenReturn(task);
        return task;
    }

    @Test
    void servesExactlyTheChosenPartWithUtf8AttachmentAndNoPrintWrites() throws Exception {
        byte[] first = { 80, 75, 3, 4, 1, 2, 3 },
            second = { 80, 75, 3, 4, 9, 8, 7 };
        var firstFile = Files.write(archive.resolve("first.xlsx"), first);
        var secondFile = Files.write(archive.resolve("second.xlsx"), second);
        var a = task(11, "订单26251.xlsx", firstFile, PrintTaskStatus.PENDING.getCode());
        var b = task(12, "订单26251.xlsx", secondFile, PrintTaskStatus.PRINTED.getCode());
        var result = mvc
            .perform(get("/api/print-tasks/12/original"))
            .andExpect(status().isOk())
            .andExpect(
                content().contentType(
                    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                )
            )
            .andExpect(header().string(HttpHeaders.CACHE_CONTROL, "no-store"))
            .andExpect(header().longValue(HttpHeaders.CONTENT_LENGTH, second.length))
            .andExpect(content().bytes(second))
            .andReturn();
        var disposition = ContentDisposition.parse(
            result.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION)
        );
        assertThat(disposition.getType()).isEqualTo("attachment");
        assertThat(disposition.getFilename()).isEqualTo("订单26251.xlsx");
        mvc.perform(get("/api/print-tasks/11/original")).andExpect(content().bytes(first));
        assertThat(a.getStatus()).isEqualTo(PrintTaskStatus.PENDING.getCode());
        assertThat(b.getStatus()).isEqualTo(PrintTaskStatus.PRINTED.getCode());
        assertThat(a.getPrintCount()).isEqualTo(3);
        assertThat(b.getPrintCount()).isEqualTo(3);
        verify(tasks, never()).updateById(any(OrderSheetPrintTask.class));
        verify(tasks, never()).selectList(any());
        verifyNoInteractions(previews, orders);
    }

    @Test
    void supportsXlsAndCleansDirectoryAndControlCharactersFromDownloadNames() throws Exception {
        var file = Files.write(archive.resolve("old.xls"), new byte[] { 1, 2, 3 });
        task(13, "C:\\fakepath\\旧订单\r\n001.xls", file, PrintTaskStatus.FAILED.getCode());
        var result = mvc
            .perform(get("/api/print-tasks/13/original"))
            .andExpect(status().isOk())
            .andExpect(content().contentType("application/vnd.ms-excel"))
            .andReturn();
        assertThat(
            ContentDisposition.parse(
                result.getResponse().getHeader(HttpHeaders.CONTENT_DISPOSITION)
            ).getFilename()
        ).isEqualTo("旧订单__001.xls");
        verifyNoInteractions(previews);
    }

    @Test
    void rejectsInvalidMissingOrUnsafeFilesWithoutFallingBackToAnotherTask() throws Exception {
        var valid = Files.write(archive.resolve("valid.xlsx"), new byte[] { 1 });
        task(14, "expired.xlsx", valid, PrintTaskStatus.INVALID.getCode());
        task(
            15,
            "missing.xlsx",
            archive.resolve("missing.xlsx"),
            PrintTaskStatus.PENDING.getCode()
        );
        task(
            16,
            "outside.xlsx",
            directory.resolve("outside.xlsx"),
            PrintTaskStatus.PENDING.getCode()
        );
        task(
            17,
            "empty.xlsx",
            Files.createFile(archive.resolve("empty.xlsx")),
            PrintTaskStatus.PENDING.getCode()
        );
        task(
            18,
            "wrong.pdf",
            Files.write(archive.resolve("wrong.pdf"), new byte[] { 1 }),
            PrintTaskStatus.PENDING.getCode()
        );
        task(19, "no-path.xlsx", null, PrintTaskStatus.PENDING.getCode());
        for (long id : new long[] { 14, 15, 16, 17, 18, 19, 999 }) {
            mvc.perform(get("/api/print-tasks/" + id + "/original"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.success").value(false));
        }
        verify(tasks, never()).selectList(any());
        verify(tasks, never()).updateById(any(OrderSheetPrintTask.class));
        verifyNoInteractions(previews, orders);
    }
}
