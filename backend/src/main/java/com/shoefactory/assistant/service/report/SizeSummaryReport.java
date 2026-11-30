package com.shoefactory.assistant.service.report;

import com.shoefactory.assistant.util.OrderSizeQuantities;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

public record SizeSummaryReport(
        String developmentNo,
        OffsetDateTime generatedAt,
        List<String> customerStyleNos,
        List<String> colors,
        int detailCount,
        int orderCount,
        List<OrderSizeQuantities.Column> columns,
        List<Row> rows,
        Map<String, Integer> totals,
        int totalQuantity,
        List<String> visibleColumns
) {
    public record Row(String orderNo, String customerName, String sizeType,
                      String upperMaterial, String liningMaterial, String outsole,
                      Map<String, Integer> sizeQuantities, int quantity) {}
}
