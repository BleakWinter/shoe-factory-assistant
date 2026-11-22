package com.shoefactory.assistant.service.report;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.shoefactory.assistant.common.BusinessException;
import com.shoefactory.assistant.dto.SizeSummaryRequest;
import com.shoefactory.assistant.entity.OrderRecord;
import com.shoefactory.assistant.entity.OrderRecordDetail;
import com.shoefactory.assistant.entity.ShippingNoteTaskItem;
import com.shoefactory.assistant.mapper.OrderRecordDetailMapper;
import com.shoefactory.assistant.mapper.OrderRecordMapper;
import com.shoefactory.assistant.mapper.ShippingNoteTaskItemMapper;
import com.shoefactory.assistant.service.CustomerPriceService;
import com.shoefactory.assistant.service.LedgerDataService;
import com.shoefactory.assistant.util.DevelopmentNoUtil;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class SizeSummaryService {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final List<String> SIZES = List.of("5", "5.5", "6", "6.5", "7", "7.5", "8", "8.5", "9", "9.5", "10", "11");
    private static final Map<String, String> COMPARISONS = Map.of("6.5", "36", "7", "37", "8", "38", "8.5", "39", "9.5", "40", "10", "41");
    private final OrderRecordDetailMapper details;
    private final OrderRecordMapper orders;
    private final ShippingNoteTaskItemMapper shipments;

    public SizeSummaryService(OrderRecordDetailMapper details, OrderRecordMapper orders,
                              ShippingNoteTaskItemMapper shipments) {
        this.details = details;
        this.orders = orders;
        this.shipments = shipments;
    }

    @Transactional(readOnly = true)
    public SizeSummaryReport build(SizeSummaryRequest request) {
        String style = normalizeStyle(request.developmentNo());
        Set<Long> ids = new LinkedHashSet<>(request.detailIds());
        if (style.isBlank() || ids.isEmpty() || ids.contains(null)) throw new BusinessException("请选择有效款号和订单明细");
        List<OrderRecordDetail> selected = new ArrayList<>(details.selectBatchIds(ids));
        if (selected.size() != ids.size()) throw new BusinessException("部分订单明细已不存在，请刷新列表");
        if (selected.stream().anyMatch(row -> !style.equals(normalizeStyle(row.getDevelopmentNo()))))
            throw new BusinessException("只能生成同一个款号的尺码汇总图");
        if (!shipments.selectList(new LambdaQueryWrapper<ShippingNoteTaskItem>()
                .in(ShippingNoteTaskItem::getSourceDetailId, ids)).isEmpty())
            throw new BusinessException("选中的明细已有出货记录，请刷新后重新选择未出货明细");
        Map<Long, OrderRecord> byOrder = orders.selectBatchIds(selected.stream().map(OrderRecordDetail::getOrderId)
                .collect(Collectors.toSet())).stream().collect(Collectors.toMap(OrderRecord::getId, row -> row));
        if (selected.stream().anyMatch(row -> !byOrder.containsKey(row.getOrderId())))
            throw new BusinessException("订单信息不完整，请刷新后重试");

        Map<String, SizeSummaryReport.Column> columns = new LinkedHashMap<>();
        SIZES.forEach(size -> columns.put(size, new SizeSummaryReport.Column(size, size, COMPARISONS.get(size))));
        Map<String, Bucket> buckets = new LinkedHashMap<>();
        Set<String> orderKeys = new HashSet<>();
        Set<String> customerStyles = new TreeSet<>();
        Set<String> colors = new TreeSet<>();
        int total = 0;
        selected.sort(Comparator.comparing((OrderRecordDetail row) -> orderNo(byOrder.get(row.getOrderId())))
                .thenComparing(OrderRecordDetail::getId));
        for (OrderRecordDetail detail : selected) {
            OrderRecord order = byOrder.get(detail.getOrderId());
            Map<String, Integer> sizes = parseSizes(detail);
            long sizeTotal = sizes.values().stream().mapToLong(Integer::longValue).sum();
            int quantity = LedgerDataService.quantity(detail);
            int multiplier = 1;
            if (sizeTotal != quantity) {
                int cartons = detail.getCartonCount() == null ? 0 : detail.getCartonCount();
                if (cartons <= 0 || sizeTotal * cartons != quantity)
                    throw new BusinessException("订单 " + orderNo(order) + " 明细 #" + detail.getId() + " 的尺码合计与双数不一致，请先核对");
                multiplier = cartons;
            }
            if (quantity <= 0) throw new BusinessException("选中的明细没有有效双数");
            String orderKey = order.getCustomerId() + ":" + orderNo(order).toUpperCase(Locale.ROOT);
            orderKeys.add(orderKey);
            if (hasText(detail.getCustomerStyleNo())) customerStyles.add(detail.getCustomerStyleNo().trim());
            if (hasText(detail.getEnglishColor())) colors.add(detail.getEnglishColor().trim());
            for (var entry : sizes.entrySet()) {
                if (entry.getValue() == 0) continue;
                String original = entry.getKey().trim().replace('／', '/').replaceAll("\\s+", "");
                boolean paired = original.contains("/");
                String type = paired ? "双码" : "单码";
                String columnKey = original;
                String[] pair = original.split("/", -1);
                if (original.isBlank() || paired && (pair.length != 2 || pair[0].isBlank() || pair[1].isBlank()))
                    throw new BusinessException("明细 #" + detail.getId() + " 的尺码标记无效，请先核对原始订单");
                if (paired && pair.length == 2 && pair[1].equals(COMPARISONS.get(pair[0]))) columnKey = pair[0];
                if (!columns.containsKey(columnKey)) {
                    // 非标准双码保留完整组合，绝不把 6.5/37 与 6.5/36 混在一起。
                    columns.put(columnKey, new SizeSummaryReport.Column(columnKey,
                            paired && pair.length == 2 ? pair[0] : original,
                            paired && pair.length == 2 ? pair[1] : null));
                }
                Bucket bucket = buckets.computeIfAbsent(orderKey + ":" + type,
                        ignored -> new Bucket(orderNo(order), order.getCustomerName(), type));
                bucket.sizes.merge(columnKey, Math.multiplyExact(entry.getValue(), multiplier), Math::addExact);
            }
            total = Math.addExact(total, quantity);
        }
        Map<String, Integer> totals = new LinkedHashMap<>();
        List<SizeSummaryReport.Row> rows = buckets.values().stream().map(bucket -> {
            bucket.sizes.forEach((key, value) -> totals.merge(key, value, Math::addExact));
            int quantity = bucket.sizes.values().stream().mapToInt(Integer::intValue).sum();
            return new SizeSummaryReport.Row(bucket.orderNo, bucket.customerName, bucket.type, bucket.sizes, quantity);
        }).toList();
        if (totals.values().stream().mapToLong(Integer::longValue).sum() != total)
            throw new BusinessException("尺码汇总校验失败，请先核对原始订单");
        return new SizeSummaryReport(style, OffsetDateTime.now(ZoneId.of("Asia/Shanghai")),
                List.copyOf(customerStyles), List.copyOf(colors), selected.size(), orderKeys.size(),
                List.copyOf(columns.values()), rows, totals, total);
    }

    private Map<String, Integer> parseSizes(OrderRecordDetail detail) {
        try {
            JsonNode node = JSON.readTree(detail.getSizeQuantitiesJson() == null ? "" : detail.getSizeQuantitiesJson());
            if (node == null || !node.isObject() || node.isEmpty()) throw new IllegalArgumentException();
            Map<String, Integer> result = new LinkedHashMap<>();
            var fields = node.fields();
            while (fields.hasNext()) {
                var field = fields.next();
                var value = field.getValue();
                if (!hasText(field.getKey()) || field.getKey().length() > 40 || !value.isIntegralNumber()
                        || !value.canConvertToInt() || value.intValue() < 0) throw new IllegalArgumentException();
                result.put(field.getKey(), value.intValue());
            }
            return result;
        } catch (Exception error) {
            throw new BusinessException("明细 #" + detail.getId() + " 缺少有效尺码数量，请先核对原始订单");
        }
    }

    private String normalizeStyle(String value) {
        String normalized = DevelopmentNoUtil.normalize(value);
        return normalized == null ? CustomerPriceService.normalize(value) : normalized.toUpperCase(Locale.ROOT);
    }

    private String orderNo(OrderRecord order) {
        return hasText(order.getOrderNo()) ? order.getOrderNo().trim() : "订单 #" + order.getId();
    }

    private boolean hasText(String value) { return value != null && !value.isBlank(); }

    private static class Bucket {
        final String orderNo;
        final String customerName;
        final String type;
        final Map<String, Integer> sizes = new LinkedHashMap<>();
        Bucket(String orderNo, String customerName, String type) {
            this.orderNo = orderNo; this.customerName = customerName; this.type = type;
        }
    }
}
