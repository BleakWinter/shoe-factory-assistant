package com.shoefactory.assistant.service.impl;

import com.shoefactory.assistant.common.BusinessException;
import com.shoefactory.assistant.entity.OrderPackingDetail;
import com.shoefactory.assistant.entity.OrderRecordDetail;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.List;

import static org.assertj.core.api.Assertions.*;

class PackingRecognitionValidatorTest {
    @Test
    void acceptsMatchingSizesAndMultiCartonRows() {
        var order = order("JCD-245-9-02", "50286138", "35779", "35786", 72, 8, "{\"6\":9}");
        var row = packing("JCD-245-9-02", "50286138", "35779", "35786", 72, 8, "{\"6\":9}");
        assertThatCode(() -> validate(List.of(order), List.of(row))).doesNotThrowAnyException();
    }

    @Test
    void reportsMissingLastStyleInsteadOfAcceptingPartialTotals() {
        var first = order("JCD-252-5-01", "50286169", "35771", "35778", 72, 8, "{\"6\":72}");
        var last = order("JCD-245-9-02", "50286138", "35779", "35786", 72, 8, "{\"6\":72}");
        var row = packing("JCD-252-5-01", "50286169", "35771", "35778", 72, 8, "{\"6\":9}");
        assertThatThrownBy(() -> validate(List.of(first, last), List.of(row)))
                .isInstanceOf(BusinessException.class).hasMessageContaining("JCD-245-9-02")
                .hasMessageContaining("50286138").hasMessageContaining("订单 72 对 / 8 箱，装箱 0 对 / 0 箱");
    }

    @Test
    void rejectsDifferentSizeDistributionEvenWhenPairsAndCartonsAgree() {
        var order = order("JCD-245-9-02", "PO1", "100", "100", 10, 1, "{\"6\":5,\"7\":5}");
        var row = packing("JCD-245-9-02", "PO1", "100", "100", 10, 1, "{\"6\":4,\"7\":6}");
        assertThatThrownBy(() -> validate(List.of(order), List.of(row)))
                .hasMessageContaining("尺码 6").hasMessageContaining("订单 5 对，装箱 4 对");
    }

    @Test
    void rejectsWrongPOEvenWhenWholeOrderTotalsAgree() {
        var order = order("JCD-245-9-02", "PO1", "100", "100", 10, 1, "{\"6\":10}");
        var row = packing("JCD-245-9-02", "PO2", "100", "100", 10, 1, "{\"6\":10}");
        assertThatThrownBy(() -> validate(List.of(order), List.of(row)))
                .hasMessageContaining("未唯一匹配").hasMessageContaining("PO2");
    }

    @Test
    void acceptsOrderWithoutPOUsingStyleAndCartonRange() {
        var order = order("JCD-245-9-02", null, "100", "100", 10, 1, "{\"6\":10}");
        var row = packing("JCD-245-9-02", "PO1", "100", "100", 10, 1, "{\"6\":10}");
        assertThatCode(() -> validate(List.of(order), List.of(row))).doesNotThrowAnyException();
    }

    @Test
    void reconcilesContinuousOrderRowsWithSameStyleAndPO() {
        var first = order("JCD-245-9-02", "PO1", "100", "101", 20, 2, "{\"6\":20}");
        var second = order("JCD-245-9-02", "PO1", "102", "103", 20, 2, "{\"6\":10}");
        var row = packing("JCD-245-9-02", "PO1", "100", "103", 40, 4, "{\"6\":10}");
        assertThatCode(() -> validate(List.of(first, second), List.of(row))).doesNotThrowAnyException();
    }

    @Test
    void rejectsDuplicateCartonsDespiteBalancedTotals() {
        var order = order("JCD-245-9-02", "PO1", "100", "101", 20, 2, "{\"6\":20}");
        var row = packing("JCD-245-9-02", "PO1", "100", "100", 10, 1, "{\"6\":10}");
        assertThatThrownBy(() -> validate(List.of(order), List.of(row, row)))
                .hasMessageContaining("箱号重复或重叠");
    }

    @Test
    void rejectsRowsOutsideOrderedCartonRange() {
        var order = order("JCD-245-9-02", "PO1", "100", "100", 10, 1, "{\"6\":10}");
        var row = packing("JCD-245-9-02", "PO1", "101", "101", 10, 1, "{\"6\":10}");
        assertThatThrownBy(() -> validate(List.of(order), List.of(row))).hasMessageContaining("箱号范围");
    }

    @Test
    void rejectsPerCartonSizesInconsistentWithDeclaredTotal() {
        var order = order("JCD-245-9-02", "PO1", "100", "101", 20, 2, "{\"6\":20}");
        var row = packing("JCD-245-9-02", "PO1", "100", "101", 20, 2, "{\"6\":20}");
        assertThatThrownBy(() -> validate(List.of(order), List.of(row))).hasMessageContaining("尺码合计×箱数");
    }

    @Test
    void rejectsCartonCountInconsistentWithRange() {
        var order = order("JCD-245-9-02", "PO1", "100", "101", 20, 2, "{\"6\":20}");
        var row = packing("JCD-245-9-02", "PO1", "100", "101", 20, 1, "{\"6\":20}");
        assertThatThrownBy(() -> validate(List.of(order), List.of(row))).hasMessageContaining("箱数与箱号范围不一致");
    }

    @Test
    void rejectsFewerCartonsEvenWhenTotalPairsAgree() {
        var order = order("JCD-245-9-02", "PO1", "100", "101", 20, 2, "{\"6\":20}");
        var row = packing("JCD-245-9-02", "PO1", "100", "100", 20, 1, "{\"6\":20}");
        assertThatThrownBy(() -> validate(List.of(order), List.of(row)))
                .hasMessageContaining("订单 20 对 / 2 箱，装箱 20 对 / 1 箱");
    }

    @Test
    void doesNotMatchSameStyleAndCartonsFromAnotherOrderPart() {
        var order = order("JCD-245-9-02", "PO1", "100", "100", 10, 1, "{\"6\":10}");
        var row = packing("JCD-245-9-02", "PO1", "100", "100", 10, 1, "{\"6\":10}");
        row.setOrderId(216L);
        assertThatThrownBy(() -> validate(List.of(order), List.of(row))).hasMessageContaining("未唯一匹配");
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "{}", "{\"6\":-1}", "{\"6\":\"10\"}", "invalid"})
    void rejectsUnavailableSizeDataInsteadOfTreatingItAsZero(String sizes) {
        var order = order("JCD-245-9-02", "PO1", "100", "100", 10, 1, "{\"6\":10}");
        var row = packing("JCD-245-9-02", "PO1", "100", "100", 10, 1, sizes);
        assertThatThrownBy(() -> validate(List.of(order), List.of(row)))
                .isInstanceOf(BusinessException.class).hasMessageContaining("尺码");
    }

    @Test
    void normalizesEquivalentDualSizeHeaders() {
        var order = order("JCD-245-9-02", "PO1", "100", "100", 10, 1, "{\"6.5 ／ 36\":10}");
        var row = packing("JCD-245-9-02", "PO1", "100", "100", 10, 1, "{\"6.5\":10}");
        assertThatCode(() -> validate(List.of(order), List.of(row))).doesNotThrowAnyException();
    }

    static void validate(List<OrderRecordDetail> orders, List<OrderPackingDetail> rows) {
        PackingRecognitionValidator.validate("TEST", orders, rows);
    }

    static OrderRecordDetail order(String style, String po, String start, String end, int pairs, int cartons, String sizes) {
        var order = new OrderRecordDetail();
        order.setId(1L);
        order.setOrderId(215L);
        order.setDevelopmentNo(style);
        order.setPoNo(po);
        order.setCartonStart(start);
        order.setCartonEnd(end);
        order.setQuantity(pairs);
        order.setCartonCount(cartons);
        order.setSizeQuantitiesJson(sizes);
        return order;
    }

    static OrderPackingDetail packing(String style, String po, String start, String end, int pairs, int cartons, String sizes) {
        var row = new OrderPackingDetail();
        row.setOrderId(215L);
        row.setCompanyStyleNo(style);
        row.setPoNo(po);
        row.setCartonStart(start);
        row.setCartonEnd(end);
        row.setTotalPairs(pairs);
        row.setCartonCount(cartons);
        row.setSizeQuantitiesJson(sizes);
        row.setRowIndex(8);
        return row;
    }
}
