package com.shoefactory.assistant.service.report;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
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
import com.shoefactory.assistant.util.OrderSizeQuantities;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class SizeSummaryService {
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

        Map<BucketKey, Bucket> buckets = new LinkedHashMap<>();
        Set<String> orderKeys = new HashSet<>();
        Set<String> customerStyles = new TreeSet<>();
        Set<String> colors = new TreeSet<>();
        int total = 0;
        selected.sort(Comparator.comparing((OrderRecordDetail row) -> orderNo(byOrder.get(row.getOrderId())))
                .thenComparing(OrderRecordDetail::getId));
        for (OrderRecordDetail detail : selected) {
            OrderRecord order = byOrder.get(detail.getOrderId());
            Map<String, Integer> sizes = OrderSizeQuantities.totalPairs(detail, orderNo(order));
            int quantity = LedgerDataService.quantity(detail);
            String orderKey = order.getCustomerId() + ":" + orderNo(order).toUpperCase(Locale.ROOT);
            String upperMaterial = material(detail.getUpperMaterial());
            String liningMaterial = material(detail.getLiningMaterial());
            orderKeys.add(orderKey);
            if (hasText(detail.getCustomerStyleNo())) customerStyles.add(detail.getCustomerStyleNo().trim());
            if (hasText(detail.getEnglishColor())) colors.add(detail.getEnglishColor().trim());
            for (var entry : sizes.entrySet()) {
                String original = entry.getKey();
                boolean paired = original.contains("/");
                String type = paired ? "双码" : "单码";
                String columnKey = OrderSizeQuantities.columnKey(original);
                Bucket bucket = buckets.computeIfAbsent(new BucketKey(orderKey, type, upperMaterial, liningMaterial),
                        ignored -> new Bucket(orderNo(order), order.getCustomerName(), type, upperMaterial, liningMaterial));
                bucket.sizes.merge(columnKey, entry.getValue(), Math::addExact);
            }
            total = Math.addExact(total, quantity);
        }
        Map<String, Integer> totals = new LinkedHashMap<>();
        List<SizeSummaryReport.Row> rows = buckets.values().stream()
                .sorted(Comparator.comparingInt((Bucket bucket) -> "单码".equals(bucket.type) ? 0 : 1))
                .map(bucket -> {
                    bucket.sizes.forEach((key, value) -> totals.merge(key, value, Math::addExact));
                    int quantity = bucket.sizes.values().stream().mapToInt(Integer::intValue).sum();
                    return new SizeSummaryReport.Row(bucket.orderNo, bucket.customerName, bucket.type,
                            bucket.upperMaterial, bucket.liningMaterial, bucket.sizes, quantity);
                }).toList();
        if (totals.values().stream().mapToLong(Integer::longValue).sum() != total)
            throw new BusinessException("尺码汇总校验失败，请先核对原始订单");
        return new SizeSummaryReport(style, OffsetDateTime.now(ZoneId.of("Asia/Shanghai")),
                List.copyOf(customerStyles), List.copyOf(colors), selected.size(), orderKeys.size(),
                OrderSizeQuantities.columns(totals.keySet()), rows, totals, total);
    }

    private String normalizeStyle(String value) {
        String normalized = DevelopmentNoUtil.normalize(value);
        return normalized == null ? CustomerPriceService.normalize(value) : normalized.toUpperCase(Locale.ROOT);
    }

    private String orderNo(OrderRecord order) {
        return hasText(order.getOrderNo()) ? order.getOrderNo().trim() : "订单 #" + order.getId();
    }

    private boolean hasText(String value) { return value != null && !value.isBlank(); }

    private String material(String value) { return value == null ? "" : value.trim(); }

    private record BucketKey(String orderKey, String sizeType, String upperMaterial, String liningMaterial) {}

    private static class Bucket {
        final String orderNo;
        final String customerName;
        final String type;
        final String upperMaterial;
        final String liningMaterial;
        final Map<String, Integer> sizes = new LinkedHashMap<>();
        Bucket(String orderNo, String customerName, String type, String upperMaterial, String liningMaterial) {
            this.orderNo = orderNo; this.customerName = customerName; this.type = type;
            this.upperMaterial = upperMaterial; this.liningMaterial = liningMaterial;
        }
    }
}
