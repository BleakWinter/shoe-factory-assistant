package com.shoefactory.assistant.controller;

import com.shoefactory.assistant.common.ApiResponse;
import com.shoefactory.assistant.dto.PageResponse;
import com.shoefactory.assistant.dto.ReceivingDtos.*;
import com.shoefactory.assistant.dto.ReceivingDtos.Record;
import com.shoefactory.assistant.service.ReceivingRecordService;
import jakarta.validation.Valid;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class ReceivingRecordController {

    private final ReceivingRecordService service;

    public ReceivingRecordController(ReceivingRecordService service) {
        this.service = service;
    }

    @GetMapping("/workshop/orders")
    public ApiResponse<PageResponse<MobileOrder>> orders(
        @RequestParam(required = false) String keyword,
        @RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "100") int size,
        @RequestParam(defaultValue = "false") boolean includeCartons,
        @RequestParam(required = false) Long orderId
    ) {
        return ApiResponse.ok(service.mobileOrders(keyword, page, size, includeCartons, orderId));
    }

    @PostMapping("/receiving-records")
    public ApiResponse<Record> receive(@Valid @RequestBody Receipt receipt) {
        return ApiResponse.ok(service.receive(receipt));
    }

    @GetMapping("/receiving-records")
    public ApiResponse<PageResponse<Record>> list(
        @RequestParam(required = false) String keyword,
        @RequestParam(required = false) String status,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate startDate,
        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate endDate,
        @RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "20") int size,
        @RequestParam(required = false) Long orderId
    ) {
        return ApiResponse.ok(service.list(keyword, status, startDate, endDate, page, size, orderId));
    }

    @GetMapping("/receiving-lines")
    public ApiResponse<PageResponse<ReceivedLine>> receivedLines(
        @RequestParam(required = false) String keyword,
        @RequestParam(required = false) String shippingStatus,
        @RequestParam(defaultValue = "1") int page,
        @RequestParam(defaultValue = "20") int size
    ) {
        return ApiResponse.ok(service.receivedLines(keyword, shippingStatus, page, size));
    }

    @PostMapping("/receiving-lines/shipping-draft")
    public ApiResponse<Draft> receivedLinesDraft(@Valid @RequestBody Selection selection) {
        return ApiResponse.ok(service.receivedLinesDraft(selection.detailIds()));
    }

    @GetMapping("/receiving-records/{id}")
    public ApiResponse<Record> get(@PathVariable long id) {
        return ApiResponse.ok(service.get(id));
    }

    @PostMapping("/receiving-records/{id}/cancel")
    public ApiResponse<Record> cancel(@PathVariable long id) {
        return ApiResponse.ok(service.cancel(id));
    }

    @PutMapping("/receiving-records/{id}/boxes/fill")
    public ApiResponse<Record> fill(@PathVariable long id, @Valid @RequestBody Fill fill) {
        return ApiResponse.ok(service.fill(id, fill));
    }

    @PostMapping("/receiving-records/{id}/shipping-draft")
    public ApiResponse<Draft> draft(@PathVariable long id, @Valid @RequestBody Selection selection) {
        return ApiResponse.ok(selection.detailIds() != null ? service.draft(id, selection.detailIds()) : service.legacyDraft(id, selection.orderIds()));
    }
}
