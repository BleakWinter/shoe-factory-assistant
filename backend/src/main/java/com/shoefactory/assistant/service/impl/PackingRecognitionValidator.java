package com.shoefactory.assistant.service.impl;

import com.shoefactory.assistant.common.BusinessException;
import com.shoefactory.assistant.entity.OrderPackingDetail;
import com.shoefactory.assistant.entity.OrderRecordDetail;
import com.shoefactory.assistant.service.LedgerDataService;
import com.shoefactory.assistant.util.DevelopmentNoUtil;
import com.shoefactory.assistant.util.OrderSizeQuantities;
import com.shoefactory.assistant.util.PackingDetailMatchUtil;
import com.shoefactory.assistant.util.PackingDetailMatchUtil.CartonRange;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/** 写入识别结果前，按同款、PO 和箱号范围核对订单，避免部分结果被标成成功。 */
final class PackingRecognitionValidator {
    private PackingRecognitionValidator() {}

    static void validate(String orderNo, List<OrderRecordDetail> orders, List<OrderPackingDetail> packing) {
        Map<Key, List<OrderRecordDetail>> orderGroups = new LinkedHashMap<>();
        for (OrderRecordDetail order : orders) {
            orderGroups.computeIfAbsent(new Key(style(order.getDevelopmentNo()), text(order.getPoNo())),
                    ignored -> new ArrayList<>()).add(order);
        }
        Map<Key, List<OrderPackingDetail>> packingGroups = new LinkedHashMap<>();
        for (OrderPackingDetail row : packing) {
            List<Key> matches = orderGroups.entrySet().stream()
                    .filter(group -> group.getKey().style().equals(style(row.getCompanyStyleNo())))
                    // 订单未填 PO 时仍按款号和箱号核对，不虚构 PO。
                    .filter(group -> group.getKey().po().isEmpty() || group.getKey().po().equals(text(row.getPoNo())))
                    .filter(group -> PackingDetailMatchUtil.isMatchingPackingDetails(group.getValue(), row))
                    .map(Map.Entry::getKey).toList();
            if (matches.size() != 1) {
                throw failure("第 " + row.getRowIndex() + " 行 " + row.getCompanyStyleNo()
                        + " / PO " + text(row.getPoNo()) + "，箱号 " + row.getCartonStart()
                        + "–" + row.getCartonEnd() + " 未唯一匹配订单款号、PO及箱号范围");
            }
            packingGroups.computeIfAbsent(matches.get(0), ignored -> new ArrayList<>()).add(row);
        }
        for (var group : orderGroups.entrySet()) {
            Key key = group.getKey();
            Totals expected = new Totals();
            for (OrderRecordDetail order : group.getValue()) {
                expected.pairs += LedgerDataService.quantity(order);
                expected.cartons += cartonCount(order.getCartonCount(), order.getCartonStart(), order.getCartonEnd());
                expected.addSizes(OrderSizeQuantities.totalPairs(order, orderNo), 1);
            }
            Totals actual = new Totals();
            List<OrderPackingDetail> rows = packingGroups.getOrDefault(key, List.of());
            List<CartonRange> ranges = new ArrayList<>();
            for (OrderPackingDetail row : rows) {
                CartonRange range = PackingDetailMatchUtil.getCartonRange(row.getCartonStart(), row.getCartonEnd());
                int cartons = cartonCount(row.getCartonCount(), row.getCartonStart(), row.getCartonEnd());
                if (range == null || cartons != (long) range.end() - range.start() + 1) {
                    throw failure(key.label() + " 第 " + row.getRowIndex() + " 行箱数与箱号范围不一致");
                }
                ranges.add(range);
                Map<String, Integer> sizes = OrderSizeQuantities.originalPairs(row.getSizeQuantitiesJson(), row.getId());
                long pairs = sizes.values().stream().mapToLong(Integer::longValue).sum() * cartons;
                if (pairs <= 0 || row.getTotalPairs() == null || pairs != row.getTotalPairs()) {
                    throw failure(key.label() + " 第 " + row.getRowIndex() + " 行尺码合计×箱数与总双数不一致");
                }
                actual.pairs += pairs;
                actual.cartons += cartons;
                actual.addSizes(sizes, cartons);
            }
            ranges.sort(Comparator.comparing(CartonRange::prefix).thenComparing(CartonRange::suffix)
                    .thenComparingInt(CartonRange::start));
            for (int i = 1; i < ranges.size(); i++) {
                CartonRange previous = ranges.get(i - 1), current = ranges.get(i);
                if (previous.prefix().equals(current.prefix()) && previous.suffix().equals(current.suffix())
                        && current.start() <= previous.end()) {
                    throw failure(key.label() + " 装箱箱号重复或重叠");
                }
            }
            if (expected.pairs != actual.pairs || expected.cartons != actual.cartons) {
                throw failure(key.label() + " 订单 " + expected.pairs + " 对 / " + expected.cartons
                        + " 箱，装箱 " + actual.pairs + " 对 / " + actual.cartons + " 箱");
            }
            var sizes = new LinkedHashSet<>(expected.sizes.keySet());
            sizes.addAll(actual.sizes.keySet());
            for (String size : sizes) {
                long ordered = expected.sizes.getOrDefault(size, 0L), packed = actual.sizes.getOrDefault(size, 0L);
                if (ordered != packed) {
                    throw failure(key.label() + " 尺码 " + size + "，订单 " + ordered + " 对，装箱 " + packed + " 对");
                }
            }
        }
    }

    private static int cartonCount(Integer declared, String start, String end) {
        if (declared != null && declared > 0) return declared;
        CartonRange range = PackingDetailMatchUtil.getCartonRange(start, end);
        return range == null ? 0 : Math.toIntExact((long) range.end() - range.start() + 1);
    }

    static String text(String value) {
        return value == null ? "" : value.trim().toUpperCase(Locale.ROOT);
    }

    static String style(String value) {
        return text(DevelopmentNoUtil.normalize(value));
    }

    private static BusinessException failure(String message) {
        return new BusinessException("装箱单核对失败：" + message + "，已保留原装箱明细");
    }

    private record Key(String style, String po) {
        String label() { return style + (po.isEmpty() ? "" : " / PO " + po); }
    }

    private static final class Totals {
        long pairs;
        long cartons;
        final Map<String, Long> sizes = new LinkedHashMap<>();

        void addSizes(Map<String, Integer> quantities, int multiplier) {
            quantities.forEach((size, count) -> sizes.merge(OrderSizeQuantities.columnKey(size),
                    (long) count * multiplier, Long::sum));
        }
    }
}
