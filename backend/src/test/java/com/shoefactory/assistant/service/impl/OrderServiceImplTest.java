package com.shoefactory.assistant.service.impl;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.shoefactory.assistant.dto.OrderRecordResponse;
import com.shoefactory.assistant.dto.PageResponse;
import com.shoefactory.assistant.entity.OrderPackingDetail;
import com.shoefactory.assistant.entity.OrderRecord;
import com.shoefactory.assistant.entity.OrderRecordDetail;
import com.shoefactory.assistant.entity.ShippingNoteTaskItem;
import com.shoefactory.assistant.mapper.OrderPackingDetailMapper;
import com.shoefactory.assistant.mapper.OrderRecordDetailMapper;
import com.shoefactory.assistant.mapper.OrderRecordMapper;
import com.shoefactory.assistant.mapper.ShippingNoteTaskItemMapper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class OrderServiceImplTest {

    @Mock private OrderRecordMapper orders;
    @Mock private OrderRecordDetailMapper details;
    @Mock private OrderPackingDetailMapper packing;
    @Mock private ShippingNoteTaskItemMapper shipmentItems;
    @InjectMocks private OrderServiceImpl service;

    private final List<OrderRecord> records = new ArrayList<>();

    @BeforeAll
    static void metadata() {
        var assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, OrderRecord.class);
        TableInfoHelper.initTableInfo(assistant, OrderRecordDetail.class);
        TableInfoHelper.initTableInfo(assistant, OrderPackingDetail.class);
        TableInfoHelper.initTableInfo(assistant, ShippingNoteTaskItem.class);
    }

    @BeforeEach
    void setUp() {
        when(orders.selectList(any())).thenReturn(records);
        when(details.selectList(any())).thenReturn(List.of());
        when(packing.selectList(any())).thenReturn(List.of());
    }

    @Test
    void filtersByTheNumericLeafReturnedByTheDevelopmentNumberSelector() {
        records.add(order(1L, "A", "JCD-172-1-02"));
        records.add(order(2L, "B", "JCD-1172-1-02"));
        records.add(order(3L, "C", "JCD-172-1-020"));
        records.add(order(4L, "D", "JCD-205-1-02"));
        records.add(order(5L, "E", null));

        var parent = service.listDevelopmentNoOptions().stream()
                .filter(option -> "172".equals(option.getValue()))
                .findFirst().orElseThrow();
        String selected = parent.getChildren().get(0).getChildren().get(0).getValue();
        assertThat(selected).isEqualTo("172-1-02");

        var result = list(selected);

        assertThat(result.getTotal()).isEqualTo(1);
        assertThat(result.getRecords()).extracting(OrderRecordResponse::getId).containsExactly(1L);
    }

    @ParameterizedTest
    @ValueSource(strings = {"172－1－02", " 172 - 1 - 02 ", "jcd-172-1-02"})
    void normalizesSearchHyphensWhitespaceAndLetterCase(String selected) {
        records.add(order(1L, "A", "JCD－172－1－02（新颜色待确认）"));
        records.add(order(2L, "B", "JCD-205-3-17"));

        assertThat(list(selected).getRecords()).extracting(OrderRecordResponse::getId).containsExactly(1L);
    }

    @Test
    void combinesSelectedNumbersAndPaginatesAfterFiltering() {
        records.add(order(1L, "A", "JCD-172-1-02,JCD-162-1-01"));
        records.add(order(2L, "B", "JCD-205-3-17"));
        records.add(order(3L, "C", "JCD-395-3-01"));

        var first = service.listOrders(null, "172-1-02,205-3-17", null, null, null, null, 1, 1);
        var second = service.listOrders(null, "172-1-02,205-3-17", null, null, null, null, 2, 1);

        assertThat(first.getTotal()).isEqualTo(2);
        assertThat(second.getTotal()).isEqualTo(2);
        assertThat(first.getRecords()).extracting(OrderRecordResponse::getId).containsExactly(2L);
        assertThat(second.getRecords()).extracting(OrderRecordResponse::getId).containsExactly(1L);
    }

    @ParameterizedTest
    @ValueSource(strings = {"新颜色待确认", "!!!", "999-1-01"})
    void invalidOrUnknownSelectionsDoNotMatchEveryOrder(String selected) {
        records.add(order(1L, "A", "JCD-172-1-02"));
        records.add(order(2L, "B", null));

        var result = list(selected);

        assertThat(result.getTotal()).isZero();
        assertThat(result.getRecords()).isEmpty();
    }

    @Test
    void anInvalidSelectionDoesNotBroadenOtherSelections() {
        records.add(order(1L, "A", "JCD-172-1-02"));
        records.add(order(2L, "B", "JCD-205-3-17"));

        assertThat(list("172-1-02,!!!").getRecords())
                .extracting(OrderRecordResponse::getId).containsExactly(1L);
    }

    @Test
    void supportsNumericStylesOnManualOrders() {
        records.add(order(1L, "A", "1001"));
        records.add(order(2L, "B", "10010"));

        assertThat(list("1001").getRecords()).extracting(OrderRecordResponse::getId).containsExactly(1L);
    }

    @ParameterizedTest
    @ValueSource(strings = {"172", "172-1"})
    void supportsDevelopmentNumberGroupsWithoutMatchingSimilarDigits(String selected) {
        records.add(order(1L, "A", "JCD-172-1-02"));
        records.add(order(2L, "B", "JCD-172-1-03"));
        records.add(order(3L, "C", "JCD-1172-1-02"));

        assertThat(list(selected).getRecords()).extracting(OrderRecordResponse::getId).containsExactly(2L, 1L);
    }

    @Test
    void includesTheEntireOrderWhenAnAppendedPartMatches() {
        records.add(order(1L, "A", "JCD-205-3-17"));
        records.add(order(2L, "A", "JCD-172-1-02"));
        records.add(order(3L, "B", "JCD-395-3-01"));

        var result = list("172-1-02");

        assertThat(result.getTotal()).isEqualTo(1);
        assertThat(result.getRecords().get(0).getPartOrderIds()).containsExactly(1L, 2L);
        assertThat(result.getRecords().get(0).getTotalQuantity()).isEqualTo(20);
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"  ", ","})
    void clearingTheSelectionReturnsAllOrders(String selected) {
        records.add(order(1L, "A", "JCD-172-1-02"));
        records.add(order(2L, "B", null));

        assertThat(list(selected).getTotal()).isEqualTo(2);
    }

    private PageResponse<OrderRecordResponse> list(String selected) {
        return service.listOrders(null, selected, null, null, null, null, 1, 20);
    }

    @Test
    void summarizesEachStyleAcrossOrdersAndPreservesEachOriginalDetail() {
        records.add(order(1L, "A", "1001,1002"));
        records.add(order(2L, "B", "1001"));
        when(details.selectList(any())).thenReturn(List.of(
                detail(11L, 1L, "1001", 600), detail(12L, 1L, "1001", 400),
                detail(13L, 1L, "1002", 200), detail(21L, 2L, "1001", 300)));
        when(shipmentItems.selectList(any())).thenReturn(List.of(shipment(11L), shipment(13L), shipment(11L)));

        var all = service.listOrderStyles(null, null, null, null, "ALL", 1, 20);
        assertThat(all.getTotal()).isEqualTo(2);
        var style = all.getRecords().get(0);
        assertThat(style.developmentNo()).isEqualTo("1001");
        assertThat(style.quantity()).isEqualTo(1300);
        assertThat(style.shippedQuantity()).isEqualTo(600);
        assertThat(style.unshippedQuantity()).isEqualTo(700);
        assertThat(style.orderCount()).isEqualTo(2);
        assertThat(style.orders()).extracting(row -> row.detailId()).containsExactly(21L, 11L, 12L);
        assertThat(style.orders()).extracting(row -> row.key()).doesNotHaveDuplicates();
        assertThat(style.orders()).extracting(row -> row.shipmentStatus())
                .containsOnly("UNSHIPPED", "SHIPPED");
        assertThat(style.orders().get(1).quantity()).isEqualTo(600);
        assertThat(style.orders().get(1).lineNo()).isEqualTo(1);
        assertThat(style.orders().get(2).quantity()).isEqualTo(400);
        assertThat(style.orders().get(2).lineNo()).isEqualTo(2);

        var unshipped = service.listOrderStyles(null, null, null, null, "UNSHIPPED", 1, 20);
        assertThat(unshipped.getTotal()).isEqualTo(1);
        assertThat(unshipped.getRecords().get(0).quantity()).isEqualTo(700);
        assertThat(unshipped.getRecords().get(0).shippedQuantity()).isZero();
        assertThat(unshipped.getRecords().get(0).orders()).extracting(row -> row.detailId()).containsExactly(21L, 12L);
        var shipped = service.listOrderStyles(null, null, null, null, "SHIPPED", 1, 20);
        assertThat(shipped.getTotal()).isEqualTo(2);
        assertThat(shipped.getRecords().get(0).orderCount()).isEqualTo(1);
        assertThat(shipped.getRecords().get(0).orders()).extracting(row -> row.detailId()).containsExactly(11L);
        var secondPage = service.listOrderStyles(null, null, null, null, "ALL", 2, 1);
        assertThat(secondPage.getTotal()).isEqualTo(2);
        assertThat(secondPage.getRecords()).extracting(row -> row.developmentNo()).containsExactly("1002");
    }

    @Test
    void summarizesDistinctMaterialsWithinTheSelectedStyleAndShipmentScope() {
        records.add(order(1L, "A", "1001,1002"));
        records.add(order(2L, "B", "1001"));
        var shippedDetail = detail(11L, 1L, "1001", 600);
        shippedDetail.setUpperMaterial(" 羊皮 ");
        shippedDetail.setLiningMaterial("猪皮里\n羊皮垫脚");
        shippedDetail.setOutsole(" 橡胶底 ");
        var repeatedMaterial = detail(12L, 1L, "1001", 400);
        repeatedMaterial.setUpperMaterial("羊皮");
        repeatedMaterial.setLiningMaterial(" 猪皮里\n羊皮垫脚 ");
        repeatedMaterial.setOutsole("橡胶底");
        var blankMaterial = detail(13L, 1L, "1001", 100);
        blankMaterial.setUpperMaterial("  ");
        var otherStyle = detail(14L, 1L, "1002", 200);
        otherStyle.setUpperMaterial("牛皮");
        otherStyle.setLiningMaterial("布里");
        var otherOrder = detail(21L, 2L, "1001", 300);
        otherOrder.setUpperMaterial("绒面羊皮");
        otherOrder.setLiningMaterial("超纤里/垫脚");
        otherOrder.setOutsole("TPR底");
        when(details.selectList(any())).thenReturn(List.of(
                shippedDetail, repeatedMaterial, blankMaterial, otherStyle, otherOrder));
        when(shipmentItems.selectList(any())).thenReturn(List.of(shipment(11L)));

        var all = service.getOrderStyle("1001", null, null, "ALL");
        assertThat(all.upperMaterials()).containsExactly("绒面羊皮", "羊皮");
        assertThat(all.liningMaterials()).containsExactly("超纤里/垫脚", "猪皮里\n羊皮垫脚");
        assertThat(all.outsoles()).containsExactly("TPR底", "橡胶底");
        assertThat(all.quantity()).isEqualTo(1400);
        assertThat(all.orders().get(0).upperMaterial()).isEqualTo("绒面羊皮");
        assertThat(all.orders().get(0).liningMaterial()).isEqualTo("超纤里/垫脚");
        assertThat(all.orders().get(0).outsole()).isEqualTo("TPR底");

        var shipped = service.listOrderStyles(null, "1001", null, null, "SHIPPED", 1, 20)
                .getRecords().get(0);
        assertThat(shipped.upperMaterials()).containsExactly("羊皮");
        assertThat(shipped.liningMaterials()).containsExactly("猪皮里\n羊皮垫脚");
        var unshipped = service.listOrderStyles(null, "1001", null, null, "UNSHIPPED", 1, 20)
                .getRecords().get(0);
        assertThat(unshipped.upperMaterials()).containsExactly("绒面羊皮", "羊皮");
        assertThat(unshipped.liningMaterials()).containsExactly("超纤里/垫脚", "猪皮里\n羊皮垫脚");
    }

    @Test
    void filtersStyleSegmentsBeforeGroupingAndPaginatesTheStyleSummaries() {
        records.add(order(1L, "A", "JCD-172-1-02,JCD-172-1-020"));
        records.add(order(2L, "B", "JCD-172-1-02"));
        when(details.selectList(any())).thenReturn(List.of(
                detail(11L, 1L, "JCD-172-1-02", 100), detail(12L, 1L, "JCD-172-1-020", 200),
                detail(21L, 2L, "JCD-172-1-02", 300)));
        when(shipmentItems.selectList(any())).thenReturn(List.of());

        var selected = service.listOrderStyles(null, "172-1-02", null, null, "ALL", 1, 1);
        assertThat(selected.getTotal()).isEqualTo(1);
        assertThat(selected.getRecords().get(0).quantity()).isEqualTo(400);
        assertThat(selected.getRecords().get(0).orders()).extracting(row -> row.detailId()).containsExactly(21L, 11L);
        var secondPage = service.listOrderStyles(null, "172", null, null, "ALL", 2, 1);
        assertThat(secondPage.getTotal()).isEqualTo(2);
        assertThat(secondPage.getRecords().get(0).developmentNo()).isEqualTo("JCD-172-1-020");
        assertThat(secondPage.getRecords().get(0).quantity()).isEqualTo(200);
    }

    @Test
    void normalizesStylesAndCountsAppendedPartsAsOneOrderWhileRetainingEveryDetail() {
        records.add(order(1L, "A", "JCD-172-1-02"));
        records.add(order(2L, "A", "JCD-172-1-02"));
        OrderRecord otherCustomer = order(3L, "A", "JCD-172-1-02");
        otherCustomer.setCustomerId(2L);
        records.add(otherCustomer);
        var first = detail(11L, 1L, "jcd－172－1－02", 600);
        first.setSizeQuantitiesJson("{\"36\":12}");
        first.setCartonCount(50);
        when(details.selectList(any())).thenReturn(List.of(first,
                detail(21L, 2L, "JCD-172-1-02", 400), detail(31L, 3L, "JCD-172-1-02", 200)));
        when(shipmentItems.selectList(any())).thenReturn(List.of(shipment(11L)));

        var result = service.listOrderStyles(null, null, null, null, "ALL", 1, 20);
        assertThat(result.getTotal()).isEqualTo(1);
        var style = result.getRecords().get(0);
        assertThat(style.developmentNo()).isEqualTo("JCD-172-1-02");
        assertThat(style.quantity()).isEqualTo(1200);
        assertThat(style.shippedQuantity()).isEqualTo(600);
        assertThat(style.unshippedQuantity()).isEqualTo(600);
        assertThat(style.orderCount()).isEqualTo(2);
        assertThat(style.orders()).extracting(row -> row.key()).doesNotHaveDuplicates();
        var firstPart = style.orders().get(1);
        assertThat(firstPart.order().getPartOrderIds()).containsExactly(1L, 2L);
        assertThat(firstPart.partNo()).isEqualTo(1);
        assertThat(firstPart.quantity()).isEqualTo(600);
        assertThat(firstPart.hasSizeQuantities()).isTrue();
        assertThat(firstPart.sizeQuantities()).containsEntry("36", 600);
        var secondPart = style.orders().get(2);
        assertThat(secondPart.partNo()).isEqualTo(2);
        assertThat(secondPart.quantity()).isEqualTo(400);
        assertThat(secondPart.unshippedQuantity()).isEqualTo(400);
    }

    @Test
    void exposesReconciledSizesAndKeepsInvalidOrMissingSizesFromBlockingTheDetailPage() {
        records.add(order(1L, "A", "1001"));
        var totalSizes = detail(11L, 1L, "1001", 5);
        totalSizes.setCartonCount(10);
        totalSizes.setSizeQuantitiesJson("{\"6\":2,\"7\":3}");
        var cartonSizes = detail(12L, 1L, "1001", 20);
        cartonSizes.setCartonCount(4);
        cartonSizes.setSizeQuantitiesJson("{\" 6.5 ／ 36 \":2,\"6.5/37\":3}");
        var inconsistent = detail(13L, 1L, "1001", 23);
        inconsistent.setCartonCount(4);
        inconsistent.setSizeQuantitiesJson("{\"6\":2,\"7\":3}");
        var invalid = detail(14L, 1L, "1001", 2);
        invalid.setSizeQuantitiesJson("{\"6\":2.5}");
        var missing = detail(15L, 1L, "1001", 10);
        when(details.selectList(any())).thenReturn(List.of(totalSizes, cartonSizes, inconsistent, invalid, missing));
        when(shipmentItems.selectList(any())).thenReturn(List.of());

        var result = service.getOrderStyle("1001", null, null, "ALL");

        assertThat(result.orders()).hasSize(5);
        assertThat(result.orders().get(0).sizeQuantities()).containsEntry("6", 2).containsEntry("7", 3);
        assertThat(result.orders().get(1).sizeQuantities()).containsEntry("6.5/36", 8).containsEntry("6.5/37", 12);
        assertThat(result.orders().get(1).hasSizeQuantities()).isTrue();
        assertThat(result.sizeColumns()).extracting(column -> column.key())
                .containsExactly("5", "5.5", "6", "6.5", "7", "7.5", "8", "8.5", "9", "9.5", "10", "11", "6.5/37");
        assertThat(result.sizeColumns()).filteredOn(column -> column.key().equals("6.5"))
                .singleElement().satisfies(column -> assertThat(column.doubleLabel()).isEqualTo("36"));
        assertThat(result.sizeColumns()).filteredOn(column -> column.key().equals("6.5/37"))
                .singleElement().satisfies(column -> assertThat(column.doubleLabel()).isEqualTo("37"));
        assertThat(result.orders().get(2).sizeQuantities()).isEmpty();
        assertThat(result.orders().get(2).sizeQuantitiesError()).contains("尺码合计与双数不一致");
        assertThat(result.orders().get(3).sizeQuantitiesError()).contains("有效尺码数量");
        assertThat(result.orders().get(4).sizeQuantitiesError()).isNull();
        assertThat(result.orders().subList(2, 5)).allMatch(row -> !row.hasSizeQuantities());
    }

    @Test
    void doesNotInventShipmentStatusesOrQuantitiesFromUnrecognizedOrderSummaries() {
        records.add(order(1L, "A", "JCD-172-1-02,JCD-205-3-17"));
        assertThat(service.listOrderStyles(null, null, null, null, "ALL", 1, 20).getRecords()).isEmpty();
        assertThat(service.listOrderStyles(null, null, null, null, "UNSHIPPED", 1, 20).getRecords()).isEmpty();
        assertThat(service.listOrderStyles(null, null, null, null, "SHIPPED", 1, 20).getRecords()).isEmpty();
    }

    @Test
    void loadsOneExactStyleForTheStandaloneOrderPageWithoutMatchingItsSuffixVariants() {
        records.add(order(1L, "A", "1001,1001-1"));
        when(details.selectList(any())).thenReturn(List.of(
                detail(11L, 1L, "1001", 600), detail(12L, 1L, "1001-1", 400)));
        when(shipmentItems.selectList(any())).thenReturn(List.of(shipment(11L)));

        var result = service.getOrderStyle("1001", null, null, "ALL");
        assertThat(result.developmentNo()).isEqualTo("1001");
        assertThat(result.quantity()).isEqualTo(600);
        assertThat(result.orders()).extracting(row -> row.detailId()).containsExactly(11L);
        assertThat(result.orders().get(0).shipmentStatus()).isEqualTo("SHIPPED");
    }

    private OrderRecordDetail detail(long id, long orderId, String style, int quantity) {
        var detail = new OrderRecordDetail();
        detail.setId(id);
        detail.setOrderId(orderId);
        detail.setLineNo((int) (id % 10));
        detail.setDevelopmentNo(style);
        detail.setQuantity(quantity);
        return detail;
    }

    private ShippingNoteTaskItem shipment(long detailId) {
        var item = new ShippingNoteTaskItem();
        item.setSourceDetailId(detailId);
        return item;
    }

    private OrderRecord order(long id, String orderNo, String developmentNos) {
        var order = new OrderRecord();
        order.setId(id);
        order.setCustomerId(1L);
        order.setOrderNo(orderNo);
        order.setDevelopmentNos(developmentNos);
        order.setSourceType(3);
        order.setTotalQuantity(10);
        order.setCreatedAt(LocalDateTime.of(2026, 10, 1, 0, 0).plusMinutes(id));
        return order;
    }
}
