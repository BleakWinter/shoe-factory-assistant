package com.shoefactory.assistant.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

public final class ReceivingDtos {

    private ReceivingDtos() {}

    public record Receipt(
        @NotBlank @Size(max = 64) String requestId,
        @Size(max = 64) String operator,
        @NotEmpty @Size(max = 500) List<@NotNull @Valid ReceiptBox> boxes
    ) {}

    public record ReceiptBox(
        @NotNull @Positive Long orderId,
        @NotBlank @Size(max = 64) String cartonNo,
        @NotNull @Min(0) Integer actualPairs,
        @Size(max = 64) String shortReason
    ) {}

    public record Fill(@NotNull @Positive Long orderId, @NotBlank String cartonNo) {}

    public record ReworkRequest(
        @NotNull @Positive Long sourceDetailId,
        @NotNull @Positive Integer expectedItemCount,
        @Size(max = 200) String reason
    ) {}

    public record Rework(
        String taskNo, long orderId, String orderNo, long detailId, String developmentNo,
        List<String> cartonNos, int pairs, String reason, LocalDateTime returnedAt
    ) {}

    public record Selection(
        @Size(max = 100) List<@NotNull @Positive Long> detailIds,
        @Size(max = 100) List<@NotNull @Positive Long> orderIds
    ) {}

    public record Box(
        long id,
        String cartonNo,
        int expectedPairs,
        int actualPairs,
        boolean received,
        String shortReason,
        LocalDateTime receivedAt,
        Long receivedRecordId
    ) {}

    public record Line(
        String id,
        String developmentNo,
        Long orderDetailId,
        Long packingDetailId,
        List<Box> boxes,
        boolean readyToShip,
        boolean receivedInRecord
    ) {}

    public record Order(long orderId, String orderNo, String customerName, List<Line> lines) {}

    public record Record(
        long id,
        String recordNo,
        String operator,
        LocalDateTime finishedAt,
        LocalDateTime createdAt,
        int receivedBoxCount,
        int receivedPairs,
        int shortBoxCount,
        List<Long> shippedOrderIds,
        List<Long> shippedDetailIds,
        List<Order> orders,
        List<Rework> reworks,
        boolean cancelled,
        boolean cancellable
    ) {}

    public record Draft(
        long recordId,
        String recordNo,
        List<Long> recordIds,
        List<Long> orderIds,
        List<Long> detailIds,
        List<OrderRecordResponse> orders,
        List<OrderRecordDetailResponse> details,
        List<OrderPackingDetailResponse> packingDetails
    ) {}

    public record ReceiptSource(
        long recordId,
        String recordNo,
        LocalDateTime receivedAt,
        String operator,
        int boxCount,
        int pairs
    ) {}

    public record ReceivedLine(
        long orderId,
        String orderNo,
        String customerName,
        Line line,
        String shippingStatus,
        List<ReceiptSource> receipts,
        LocalDateTime lastReceivedAt,
        String issue
    ) {}

    public record MobileBox(String no, int exp, int act, String reason, String receivedAt) {}

    public record MobileLine(
        String id,
        String dev,
        int pairs,
        Map<String, Integer> sizes,
        List<MobileBox> boxes,
        boolean shipped
    ) {}

    public record MobileOrder(
        long id, String no, String customer, String due, List<MobileLine> lines, String receivingError
    ) {}
}
