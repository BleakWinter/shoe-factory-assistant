package com.shoefactory.assistant.util;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.shoefactory.assistant.common.BusinessException;
import com.shoefactory.assistant.entity.OrderRecordDetail;
import com.shoefactory.assistant.service.LedgerDataService;

import java.util.Collections;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;

/** 详情表格与汇总图片共用的尺码总双数，保留原始单码／双码组合。 */
public final class OrderSizeQuantities {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final List<String> SIZES = List.of("5", "5.5", "6", "6.5", "7", "7.5", "8", "8.5", "9", "9.5", "10", "11");
    private static final Map<String, String> COMPARISONS = Map.of("6.5", "36", "7", "37", "8", "38", "8.5", "39", "9.5", "40", "10", "41");

    public record Column(String key, String label, String doubleLabel) {}

    private OrderSizeQuantities() {}

    public static String columnKey(String size) {
        String[] pair = size.split("/", -1);
        return pair.length == 2 && pair[1].equals(COMPARISONS.get(pair[0])) ? pair[0] : size;
    }

    public static List<Column> columns(Collection<String> sizes) {
        Map<String, Column> columns = new LinkedHashMap<>();
        SIZES.forEach(size -> columns.put(size, new Column(size, size, COMPARISONS.get(size))));
        for (String size : new TreeSet<>(sizes)) {
            String key = columnKey(size);
            if (columns.containsKey(key)) continue;
            String[] pair = size.split("/", -1);
            columns.put(key, new Column(key, pair[0], pair.length == 2 ? pair[1] : null));
        }
        return List.copyOf(columns.values());
    }

    public static Map<String, Integer> totalPairs(OrderRecordDetail detail, String orderNo) {
        Map<String, Integer> sizes = parse(detail.getSizeQuantitiesJson(), detail.getId());
        long sizeTotal = sizes.values().stream().mapToLong(Integer::longValue).sum();
        int quantity = LedgerDataService.quantity(detail);
        int multiplier = 1;
        if (sizeTotal != quantity) {
            int cartons = detail.getCartonCount() == null ? 0 : detail.getCartonCount();
            if (cartons <= 0 || sizeTotal * cartons != quantity)
                throw new BusinessException("订单 " + orderNo + " 明细 #" + detail.getId() + " 的尺码合计与双数不一致，请先核对");
            multiplier = cartons;
        }
        if (quantity <= 0) throw new BusinessException("选中的明细没有有效双数");
        return normalize(sizes, multiplier, detail.getId());
    }

    public static Map<String, Integer> originalPairs(String json, Long detailId) {
        return normalize(parse(json, detailId), 1, detailId);
    }

    private static Map<String, Integer> normalize(Map<String, Integer> sizes, int multiplier, Long detailId) {
        Map<String, Integer> totals = new LinkedHashMap<>();
        for (var entry : sizes.entrySet()) {
            if (entry.getValue() == 0) continue;
            String key = entry.getKey().trim().replace('／', '/').replaceAll("\\s+", "");
            String[] pair = key.split("/", -1);
            if (key.isBlank() || key.contains("/") && (pair.length != 2 || pair[0].isBlank() || pair[1].isBlank()))
                throw new BusinessException("明细 #" + detailId + " 的尺码标记无效，请先核对原始订单");
            totals.merge(key, Math.multiplyExact(entry.getValue(), multiplier), Math::addExact);
        }
        return Collections.unmodifiableMap(totals);
    }

    private static Map<String, Integer> parse(String json, Long detailId) {
        try {
            JsonNode node = JSON.readTree(json == null ? "" : json);
            if (node == null || !node.isObject() || node.isEmpty()) throw new IllegalArgumentException();
            Map<String, Integer> result = new LinkedHashMap<>();
            var fields = node.fields();
            while (fields.hasNext()) {
                var field = fields.next();
                var value = field.getValue();
                if (field.getKey().isBlank() || field.getKey().length() > 40 || !value.isIntegralNumber()
                        || !value.canConvertToInt() || value.intValue() < 0) throw new IllegalArgumentException();
                result.put(field.getKey(), value.intValue());
            }
            return result;
        } catch (Exception error) {
            throw new BusinessException("明细 #" + detailId + " 缺少有效尺码数量，请先核对原始订单");
        }
    }
}
