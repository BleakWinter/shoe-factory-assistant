package com.shoefactory.assistant.service.report;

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
        List<Column> columns,
        List<Row> rows,
        Map<String, Integer> totals,
        int totalQuantity
) {
    public record Column(String key, String label, String doubleLabel) {}
    public record Row(String orderNo, String customerName, String sizeType,
                      Map<String, Integer> sizeQuantities, int quantity) {}
}
