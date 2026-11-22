package com.shoefactory.assistant.dto;

/** 一条原始订单明细对应一行，相同订单、相同款号也不合并。 */
public record OrderStyleResponse(
        String key,
        OrderRecordResponse order,
        Long detailId,
        int partNo,
        Integer lineNo,
        String developmentNo,
        String imageUrl,
        Integer quantity,
        Integer shippedQuantity,
        Integer unshippedQuantity,
        Integer cartonCount,
        String shipmentStatus,
        boolean hasSizeQuantities
) {}
