package com.shoefactory.assistant.dto;

import java.util.List;

/** 款号汇总行，关联订单页面保留每条原始订单明细。 */
public record OrderStyleSummaryResponse(
        String key,
        String developmentNo,
        String imageUrl,
        int quantity,
        int shippedQuantity,
        int unshippedQuantity,
        int orderCount,
        List<OrderStyleResponse> orders
) {}
