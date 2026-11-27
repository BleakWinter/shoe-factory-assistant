package com.shoefactory.assistant.dto;

import com.shoefactory.assistant.entity.OrderPackingDetail;
import com.shoefactory.assistant.entity.OrderRecordDetail;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class OrderDetailSizeResponseTest {
    @Test void orderDisplayExpandsVerifiedCartonSizesAndPreservesTheOriginalData() {
        var detail = new OrderRecordDetail();
        detail.setId(1L); detail.setOrderId(10L); detail.setQuantity(20); detail.setCartonCount(4);
        detail.setSizeQuantitiesJson("{\"6.5/36\":2,\"6.5/37\":3}");

        var response = OrderRecordDetailResponse.from(detail, List.of(), null, "A");

        assertThat(response.getSizeQuantities()).containsEntry("6.5/36", 2).containsEntry("6.5/37", 3);
        assertThat(response.getDisplaySizeQuantities()).containsEntry("6.5/36", 8).containsEntry("6.5/37", 12);
        assertThat(response.getSizeColumns()).filteredOn(column -> column.key().equals("6.5/37"))
                .singleElement().satisfies(column -> assertThat(column.doubleLabel()).isEqualTo("37"));
        assertThat(response.getSizeQuantitiesError()).isNull();
    }

    @Test void anUnreconciledOrMalformedDetailDoesNotInventDisplayCountsOrBreakThePage() {
        var detail = new OrderRecordDetail();
        detail.setId(1L); detail.setOrderId(10L); detail.setQuantity(23); detail.setCartonCount(4);
        detail.setSizeQuantitiesJson("{\"6\":2,\"7\":3}");
        var response = OrderRecordDetailResponse.from(detail, List.of());
        assertThat(response.getDisplaySizeQuantities()).isEmpty();
        assertThat(response.getSizeQuantitiesError()).contains("尺码合计与双数不一致");

        detail.setSizeQuantitiesJson("{\"6\":2.5}");
        assertThat(OrderRecordDetailResponse.from(detail, List.of()).getSizeQuantitiesError()).contains("有效尺码数量");
    }

    @Test void packingDisplayKeepsTheOriginalPerCartonCountsAndNormalizesPairLabels() {
        var detail = new OrderPackingDetail();
        detail.setId(2L); detail.setCartonCount(4); detail.setTotalPairs(20);
        detail.setSizeQuantitiesJson("{\" 6.5 ／ 36 \":2,\"7/37\":3}");

        var response = OrderPackingDetailResponse.from(detail);

        assertThat(response.getDisplaySizeQuantities()).containsEntry("6.5/36", 2).containsEntry("7/37", 3);
        assertThat(response.getTotalPairs()).isEqualTo(20);
        assertThat(response.getSizeQuantitiesError()).isNull();
    }
}
