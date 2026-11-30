package com.shoefactory.assistant.service.report;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.shoefactory.assistant.common.BusinessException;
import com.shoefactory.assistant.dto.SizeSummaryRequest;
import com.shoefactory.assistant.entity.OrderRecord;
import com.shoefactory.assistant.entity.OrderRecordDetail;
import com.shoefactory.assistant.entity.ShippingNoteTaskItem;
import com.shoefactory.assistant.mapper.OrderRecordMapper;
import com.shoefactory.assistant.mapper.OrderRecordDetailMapper;
import com.shoefactory.assistant.mapper.ShippingNoteTaskItemMapper;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import java.util.List;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
class SizeSummaryServiceTest {
    @Mock OrderRecordDetailMapper details;
    @Mock OrderRecordMapper orders;
    @Mock ShippingNoteTaskItemMapper shipments;
    @InjectMocks SizeSummaryService service;

    @BeforeAll static void metadata() {
        var assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        TableInfoHelper.initTableInfo(assistant, ShippingNoteTaskItem.class);
    }
    @BeforeEach void defaults() {
        var order = new OrderRecord();
        order.setId(1L); order.setCustomerId(1L); order.setOrderNo("A"); order.setCustomerName("客户甲");
        lenient().when(orders.selectBatchIds(anyCollection())).thenReturn(List.of(order));
        lenient().when(shipments.selectList(any())).thenReturn(List.of());
    }
    @Test void deduplicatesDetailIdsAndCombinesTheSameOrderWithoutDoubleCounting() {
        when(details.selectBatchIds(anyCollection())).thenReturn(List.of(row(11, 2, "{\"6\":2}"), row(12, 3, "{\"7\":3}")));
        var report = service.build(request(11L, 11L, 12L));
        assertThat(report.detailCount()).isEqualTo(2);
        assertThat(report.orderCount()).isEqualTo(1);
        assertThat(report.rows()).hasSize(1);
        assertThat(report.totalQuantity()).isEqualTo(5);
        assertThat(report.totals()).containsEntry("6", 2).containsEntry("7", 3);
    }
    @Test void multipliesPerCartonSizesOnlyWhenTheyReconcileWithTheOrderQuantity() {
        var detail = row(11, 20, "{\"6\":2,\"7\":3}"); detail.setCartonCount(4);
        when(details.selectBatchIds(anyCollection())).thenReturn(List.of(detail));
        var report = service.build(request(11L));
        assertThat(report.totals()).containsEntry("6", 8).containsEntry("7", 12);
        assertThat(report.totalQuantity()).isEqualTo(20);
    }
    @Test void keepsQuantitiesWithTheirMaterialsAndOnlyCombinesMatchingMaterials() {
        var first = row(11, 2, "{\"6\":2}");
        first.setUpperMaterial("羊皮"); first.setLiningMaterial("猪皮里\n羊皮垫脚");
        var same = row(12, 3, "{\"7\":3}");
        same.setUpperMaterial(" 羊皮 "); same.setLiningMaterial(" 猪皮里\n羊皮垫脚 ");
        var differentUpper = row(13, 4, "{\"8\":4}");
        differentUpper.setUpperMaterial("牛皮"); differentUpper.setLiningMaterial("猪皮里\n羊皮垫脚");
        var differentLining = row(14, 6, "{\"9\":6}");
        differentLining.setUpperMaterial("羊皮"); differentLining.setLiningMaterial("超纤里/垫脚");
        var blank = row(15, 1, "{\"10\":1}"); blank.setLiningMaterial(" ");
        var missing = row(16, 2, "{\"10\":2}"); missing.setUpperMaterial(" ");
        when(details.selectBatchIds(anyCollection())).thenReturn(List.of(
                first, same, differentUpper, differentLining, blank, missing));

        var report = service.build(new SizeSummaryRequest("JCD-195-24-01", List.of(11L, 12L, 13L, 14L, 15L, 16L),
                List.of("orderNo", "upperMaterial", "liningMaterial", "sizeType", "quantity")));

        assertThat(report.rows()).extracting(SizeSummaryReport.Row::upperMaterial,
                        SizeSummaryReport.Row::liningMaterial, SizeSummaryReport.Row::quantity)
                .containsExactly(tuple("羊皮", "猪皮里\n羊皮垫脚", 5),
                        tuple("牛皮", "猪皮里\n羊皮垫脚", 4), tuple("羊皮", "超纤里/垫脚", 6), tuple("", "", 3));
        assertThat(report.rows().get(0).sizeQuantities()).containsEntry("6", 2).containsEntry("7", 3);
        assertThat(report.orderCount()).isEqualTo(1);
        assertThat(report.totalQuantity()).isEqualTo(18);
        assertThat(report.totals()).containsEntry("6", 2).containsEntry("7", 3).containsEntry("8", 4)
                .containsEntry("9", 6).containsEntry("10", 3);
    }
    @Test void refusesSizesThatCannotBeReconciledInsteadOfInventingAProportion() {
        var detail = row(11, 23, "{\"6\":2,\"7\":3}"); detail.setCartonCount(4);
        when(details.selectBatchIds(anyCollection())).thenReturn(List.of(detail));
        assertThatThrownBy(() -> service.build(request(11L))).isInstanceOf(BusinessException.class).hasMessageContaining("尺码合计与双数不一致");
    }
    @Test void hidesMaterialsByDefaultAndCombinesRowsWhoseVisibleFieldsMatch() {
        var first = row(11, 2, "{\"6\":2}");
        first.setUpperMaterial("羊皮"); first.setLiningMaterial("猪皮里"); first.setOutsole("橡胶底");
        var second = row(12, 3, "{\"7\":3}");
        second.setUpperMaterial("牛皮"); second.setLiningMaterial("布里"); second.setOutsole("TPR底");
        when(details.selectBatchIds(anyCollection())).thenReturn(List.of(first, second));

        var report = service.build(request(11L, 12L));

        assertThat(report.rows()).hasSize(1);
        assertThat(report.rows().get(0).quantity()).isEqualTo(5);
        assertThat(report.visibleColumns()).doesNotContain("upperMaterial", "liningMaterial", "outsole");
        assertThat(report.rows().get(0).upperMaterial()).isEmpty();
        assertThat(report.rows().get(0).liningMaterial()).isEmpty();
        assertThat(report.rows().get(0).outsole()).isEmpty();
    }
    @Test void groupsByTheSelectedOutsoleAndKeepsHiddenSizeQuantitiesInTheFullTotal() {
        var first = row(11, 2, "{\"6\":2}"); first.setOutsole(" 橡胶底 "); first.setUpperMaterial("羊皮");
        var same = row(12, 3, "{\"7\":3}"); same.setOutsole("橡胶底"); same.setUpperMaterial("牛皮");
        var other = row(13, 4, "{\"8\":4}"); other.setOutsole("TPR底");
        when(details.selectBatchIds(anyCollection())).thenReturn(List.of(first, same, other));
        var visible = List.of("orderNo", "outsole", "sizeType", "size:7", "size:12", "quantity", "shipmentStatus");

        var report = service.build(new SizeSummaryRequest("JCD-195-24-01", List.of(11L, 12L, 13L), visible));

        assertThat(report.visibleColumns()).containsExactlyElementsOf(visible);
        assertThat(report.rows()).extracting(SizeSummaryReport.Row::outsole, SizeSummaryReport.Row::quantity)
                .containsExactly(tuple("橡胶底", 5), tuple("TPR底", 4));
        assertThat(report.totalQuantity()).isEqualTo(9);
        assertThat(report.totals()).containsEntry("6", 2).containsEntry("7", 3).containsEntry("8", 4);
        assertThat(report.columns()).extracting(column -> column.key()).contains("12");
    }
    @Test void rejectsUnknownDuplicateOrMissingRequiredDisplayColumns() {
        for (var visible : List.of(List.of("orderNo", "sizeType", "quantity", "secret"),
                List.of("orderNo", "sizeType", "quantity", "outsole", "outsole"),
                List.of("orderNo"), List.of("orderNo", "sizeType", "quantity", "size:6.5/36"))) {
            assertThatThrownBy(() -> service.build(new SizeSummaryRequest("JCD-195-24-01", List.of(11L), visible)))
                    .isInstanceOf(BusinessException.class);
        }
    }
    @Test void rejectsASelectionThatWasShippedAfterThePageLoaded() {
        when(details.selectBatchIds(anyCollection())).thenReturn(List.of(row(11, 2, "{\"6\":2}")));
        var shipment = new ShippingNoteTaskItem(); shipment.setSourceDetailId(11L);
        when(shipments.selectList(any())).thenReturn(List.of(shipment));
        assertThatThrownBy(() -> service.build(request(11L))).isInstanceOf(BusinessException.class).hasMessageContaining("已有出货记录");
    }
    @Test void keepsNonstandardPairsSeparateFromTheReferencePairAndSingleSizes() {
        when(details.selectBatchIds(anyCollection())).thenReturn(List.of(
                row(11, 2, "{\"6.5/36\":2}"), row(12, 3, "{\"6.5/37\":3}"), row(13, 4, "{\"6.5\":4}")));
        var report = service.build(request(11L, 12L, 13L));
        assertThat(report.rows()).hasSize(2);
        assertThat(report.rows()).extracting(SizeSummaryReport.Row::sizeType).containsExactly("单码", "双码");
        assertThat(report.rows()).extracting(SizeSummaryReport.Row::quantity).containsExactly(4, 5);
        assertThat(report.totals()).containsEntry("6.5", 6).containsEntry("6.5/37", 3);
        assertThat(report.columns()).extracting(column -> column.key())
                .containsExactly("5", "5.5", "6", "6.5", "7", "7.5", "8", "8.5", "9", "9.5", "10", "11", "6.5/37");
        assertThat(report.columns()).anySatisfy(column -> {
            assertThat(column.key()).isEqualTo("6.5/37"); assertThat(column.doubleLabel()).isEqualTo("37");
        });
    }
    @Test void placesAllSingleSizeRowsBeforePairedRowsWhileKeepingOrderWithinEachGroup() {
        var orderA = new OrderRecord(); orderA.setId(1L); orderA.setCustomerId(1L); orderA.setOrderNo("A");
        var orderB = new OrderRecord(); orderB.setId(2L); orderB.setCustomerId(1L); orderB.setOrderNo("B");
        var orderC = new OrderRecord(); orderC.setId(3L); orderC.setCustomerId(1L); orderC.setOrderNo("C");
        when(orders.selectBatchIds(anyCollection())).thenReturn(List.of(orderC, orderA, orderB));
        var paired = row(11, 2, "{\"6.5/36\":2}");
        var mixed = row(12, 7, "{\"7/37\":3,\"7\":4}"); mixed.setOrderId(2L);
        var single = row(13, 7, "{\"8\":7}"); single.setOrderId(3L);
        when(details.selectBatchIds(anyCollection())).thenReturn(List.of(single, paired, mixed));

        var report = service.build(request(13L, 12L, 11L));

        assertThat(report.rows()).extracting(SizeSummaryReport.Row::sizeType)
                .containsExactly("单码", "单码", "双码", "双码");
        assertThat(report.rows()).extracting(SizeSummaryReport.Row::orderNo).containsExactly("B", "C", "A", "B");
        assertThat(report.rows()).extracting(SizeSummaryReport.Row::quantity).containsExactly(4, 7, 2, 3);
        assertThat(report.orderCount()).isEqualTo(3);
        assertThat(report.totalQuantity()).isEqualTo(16);
        assertThat(report.totals()).containsEntry("6.5", 2).containsEntry("7", 7).containsEntry("8", 7);
    }
    @Test void refusesMixedStylesAndMissingDetails() {
        var other = row(12, 3, "{\"6\":3}"); other.setDevelopmentNo("JCD-195-24-10");
        when(details.selectBatchIds(anyCollection())).thenReturn(List.of(row(11, 2, "{\"6\":2}"), other));
        assertThatThrownBy(() -> service.build(request(11L, 12L))).hasMessageContaining("同一个款号");
        when(details.selectBatchIds(anyCollection())).thenReturn(List.of());
        assertThatThrownBy(() -> service.build(request(11L))).hasMessageContaining("已不存在");
    }
    @Test void refusesMissingNegativeAndFractionalQuantities() {
        for (String json : new String[]{null, "{}", "{\"6\":-1}", "{\"6\":2.5}"}) {
            when(details.selectBatchIds(anyCollection())).thenReturn(List.of(row(11, 2, json)));
            assertThatThrownBy(() -> service.build(request(11L))).hasMessageContaining("有效尺码数量");
        }
    }
    private SizeSummaryRequest request(Long... ids) { return new SizeSummaryRequest("JCD-195-24-01", List.of(ids)); }
    private OrderRecordDetail row(long id, int quantity, String json) {
        var row = new OrderRecordDetail(); row.setId(id); row.setOrderId(1L);
        row.setDevelopmentNo("JCD-195-24-01"); row.setQuantity(quantity); row.setSizeQuantitiesJson(json);
        return row;
    }
}
