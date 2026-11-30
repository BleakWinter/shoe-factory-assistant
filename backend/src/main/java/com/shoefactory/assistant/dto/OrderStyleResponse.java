package com.shoefactory.assistant.dto;

import java.util.Map;

/** 一条原始订单明细对应一行，相同订单、相同款号也不合并。 */
public record OrderStyleResponse(
        String key,
        OrderRecordResponse order,
        Long detailId,
        int partNo,
        Integer lineNo,
        String developmentNo,
        String imageUrl,
        String upperMaterial,
        String liningMaterial,
        String outsole,
        Integer quantity,
        Integer shippedQuantity,
        Integer unshippedQuantity,
        Integer cartonCount,
        String shipmentStatus,
        boolean hasSizeQuantities,
        Map<String, Integer> sizeQuantities,
        String sizeQuantitiesError
) {}
