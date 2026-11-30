package com.shoefactory.assistant.dto;

import com.shoefactory.assistant.util.OrderSizeQuantities;
import java.util.List;

/** 款号汇总行，关联订单页面保留每条原始订单明细。 */
public record OrderStyleSummaryResponse(
        String key,
        String developmentNo,
        String imageUrl,
        List<String> upperMaterials,
        List<String> liningMaterials,
        List<String> outsoles,
        int quantity,
        int shippedQuantity,
        int unshippedQuantity,
        int orderCount,
        List<OrderSizeQuantities.Column> sizeColumns,
        List<OrderStyleResponse> orders
) {}
