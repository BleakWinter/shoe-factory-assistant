package com.shoefactory.assistant.service.impl;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.core.metadata.TableInfoHelper;
import com.shoefactory.assistant.config.FileStorageProperties;
import com.shoefactory.assistant.entity.OrderPackingDetail;
import com.shoefactory.assistant.entity.OrderRecord;
import com.shoefactory.assistant.entity.OrderRecordDetail;
import com.shoefactory.assistant.entity.OrderSheetPrintTask;
import com.shoefactory.assistant.enums.OrderRecognitionStatus;
import com.shoefactory.assistant.mapper.OrderPackingDetailMapper;
import com.shoefactory.assistant.mapper.OrderRecordDetailMapper;
import com.shoefactory.assistant.mapper.OrderRecordMapper;
import com.shoefactory.assistant.mapper.OrderSheetPrintTaskMapper;
import com.shoefactory.assistant.service.OrderExcelImportService;
import com.shoefactory.assistant.util.FileStorageUtil;
import org.apache.ibatis.builder.MapperBuilderAssistant;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;

import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static com.shoefactory.assistant.service.impl.PackingRecognitionValidatorTest.*;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class OrderPackingRecognitionTest {
    @TempDir Path tempDir;
    private final OrderRecordMapper orders = mock(OrderRecordMapper.class);
    private final OrderRecordDetailMapper details = mock(OrderRecordDetailMapper.class);
    private final OrderPackingDetailMapper packing = mock(OrderPackingDetailMapper.class);
    private final OrderSheetPrintTaskMapper tasks = mock(OrderSheetPrintTaskMapper.class);
    private final OrderExcelImportService importer = mock(OrderExcelImportService.class);
    private final List<OrderPackingDetail> stored = new ArrayList<>();
    private OrderServiceImpl service;
    private OrderRecord order;

    @BeforeAll
    static void metadata() {
        var assistant = new MapperBuilderAssistant(new MybatisConfiguration(), "");
        for (Class<?> entity : List.of(OrderRecord.class, OrderRecordDetail.class,
                OrderPackingDetail.class, OrderSheetPrintTask.class)) {
            TableInfoHelper.initTableInfo(assistant, entity);
        }
    }

    @BeforeEach
    void setUp() {
        var properties = new FileStorageProperties();
        properties.setRootPath(tempDir.toString());
        service = new OrderServiceImpl(orders, tasks, details, packing, null, null, null,
                null, null, null, new FileStorageUtil(properties), importer, null, null, null, null);
        order = new OrderRecord();
        order.setId(215L);
        order.setOrderNo("26249");
        order.setSourceType(1);
        order.setTotalQuantity(30);
        order.setTotalCartonCount(3);
        order.setOrderRecognitionStatus(1);
        order.setPackingRecognitionStatus(1);
        order.setPackingErrorMessage("旧的识别错误");
        order.setErrorMessage("旧的识别错误");
        when(orders.selectById(215L)).thenReturn(order);
        when(orders.selectList(any())).thenReturn(List.of(order));
        when(orders.update(isNull(), any())).thenReturn(1);
        when(details.selectList(any())).thenReturn(List.of(
                order("JCD-245-9-02", "PO1", "100", "102", 30, 3, "{\"6\":30}")));
        when(packing.selectList(any())).thenAnswer(call -> List.copyOf(stored));
        when(packing.insert(any(OrderPackingDetail.class))).thenAnswer(call -> {
            OrderPackingDetail row = call.getArgument(0);
            row.setId(1000L + stored.size());
            stored.add(row);
            return 1;
        });
        when(packing.updateById(any(OrderPackingDetail.class))).thenAnswer(call -> {
            OrderPackingDetail row = call.getArgument(0);
            int index = java.util.stream.IntStream.range(0, stored.size())
                    .filter(i -> stored.get(i).getId().equals(row.getId())).findFirst().orElseThrow();
            stored.set(index, row);
            return 1;
        });
        var task = new OrderSheetPrintTask();
        task.setOriginalFileName("packing.xlsx");
        task.setOriginalFilePath(tempDir.resolve("packing.xlsx").toString());
        when(tasks.selectOne(any())).thenReturn(task);
    }

    @Test
    void addsMissingRowsAndRetainsExistingIdsDespiteReorderedExcelRows() {
        var first = saved(100, 6089L);
        var last = saved(102, 6189L);
        stored.addAll(List.of(first, last));
        when(importer.importPackingDetails(any(), any(), anyString()))
                .thenReturn(List.of(row(102), row(101), row(100)));

        var response = service.recognizePacking(215L);

        assertThat(response.getPackingRecognitionStatus()).isEqualTo(OrderRecognitionStatus.RECOGNIZED.getCode());
        assertThat(response.getTotalCartonCount()).isEqualTo(3);
        assertThat(response.getPackingErrorMessage()).isNull();
        assertThat(response.getErrorMessage()).isNull();
        assertThat(stored).hasSize(3);
        assertThat(stored.stream().filter(r -> r.getCartonStart().equals("100")).findFirst().orElseThrow().getId()).isEqualTo(6089L);
        assertThat(stored.stream().filter(r -> r.getCartonStart().equals("102")).findFirst().orElseThrow().getId()).isEqualTo(6189L);
        assertThat(stored).allSatisfy(row -> assertThat(row.getOrderId()).isEqualTo(215L));
        assertThat(stored.get(0).getCreatedAt()).isEqualTo(first.getCreatedAt());
        verify(packing, times(1)).insert(any(OrderPackingDetail.class));
        verify(packing, times(2)).updateById(any(OrderPackingDetail.class));
        verify(packing, never()).delete(any());
        verifyExplicitErrorReset(null);
    }

    @Test
    void failedValidationKeepsAllOldRowsAndRecordsAnActionableError() {
        stored.add(saved(100, 6089L));
        var original = List.copyOf(stored);
        when(importer.importPackingDetails(any(), any(), anyString())).thenReturn(List.of(row(100), row(101)));

        var response = service.recognizePacking(215L);

        assertThat(response.getPackingRecognitionStatus()).isEqualTo(OrderRecognitionStatus.FAILED.getCode());
        assertThat(response.getPackingErrorMessage()).contains("订单 30 对 / 3 箱，装箱 20 对 / 2 箱");
        assertThat(stored).containsExactlyElementsOf(original);
        verifyNoPackingWrites();
        verify(orders).updateById(order);
    }

    @Test
    void doesNotRemoveOrReassignAnExistingCartonAbsentFromNewFile() {
        stored.add(saved(103, 6089L));
        when(importer.importPackingDetails(any(), any(), anyString()))
                .thenReturn(List.of(row(100), row(101), row(102)));

        var response = service.recognizePacking(215L);

        assertThat(response.getPackingRecognitionStatus()).isEqualTo(OrderRecognitionStatus.FAILED.getCode());
        assertThat(response.getPackingErrorMessage()).contains("与原明细不一致");
        assertThat(stored).extracting(OrderPackingDetail::getId).containsExactly(6089L);
        assertThat(stored.get(0).getCartonStart()).isEqualTo("103");
        verifyNoPackingWrites();
    }

    @Test
    void clearsOnlyPackingErrorWhilePreservingAnOrderRecognitionError() {
        order.setOrderErrorMessage("订单识别仍需核对");
        when(importer.importPackingDetails(any(), any(), anyString()))
                .thenReturn(List.of(row(100), row(101), row(102)));

        var response = service.recognizePacking(215L);

        assertThat(response.getPackingErrorMessage()).isNull();
        assertThat(response.getOrderErrorMessage()).isEqualTo("订单识别仍需核对");
        assertThat(response.getErrorMessage()).isEqualTo("订单识别仍需核对");
        verifyExplicitErrorReset("订单识别仍需核对");
    }

    @Test
    void repeatingRecognitionDoesNotInsertDuplicateCartons() {
        when(importer.importPackingDetails(any(), any(), anyString()))
                .thenAnswer(call -> List.of(row(100), row(101), row(102)));
        service.recognizePacking(215L);
        var originalIds = stored.stream().map(OrderPackingDetail::getId).toList();

        service.recognizePacking(215L);

        assertThat(stored).hasSize(3);
        assertThat(stored).extracting(OrderPackingDetail::getId).containsExactlyElementsOf(originalIds);
        verify(packing, times(3)).insert(any(OrderPackingDetail.class));
        verify(packing, times(3)).updateById(any(OrderPackingDetail.class));
    }

    @Test
    void failedInsertThrowsInsteadOfMarkingPartialSaveSuccessful() {
        when(importer.importPackingDetails(any(), any(), anyString()))
                .thenReturn(List.of(row(100), row(101), row(102)));
        doReturn(0).when(packing).insert(any(OrderPackingDetail.class));

        assertThatThrownBy(() -> service.recognizePacking(215L)).hasMessageContaining("明细新增失败");
        verify(orders, never()).update(isNull(), any());
    }

    @SuppressWarnings({"rawtypes", "unchecked"})
    private void verifyExplicitErrorReset(String expectedGeneralError) {
        ArgumentCaptor<LambdaUpdateWrapper> update = ArgumentCaptor.forClass(LambdaUpdateWrapper.class);
        verify(orders).update(isNull(), update.capture());
        var wrapper = update.getValue();
        assertThat(wrapper.getSqlSet()).contains("packing_error_message=", "error_message=");
        // SET 参数需包含显式 null，否则 MyBatis 会把旧错误留在数据库。
        assertThat(wrapper.getParamNameValuePairs().values()).containsNull();
        assertThat(order.getErrorMessage()).isEqualTo(expectedGeneralError);
    }

    private void verifyNoPackingWrites() {
        verify(packing, never()).insert(any(OrderPackingDetail.class));
        verify(packing, never()).updateById(any(OrderPackingDetail.class));
        verify(packing, never()).delete(any());
    }

    private OrderPackingDetail saved(int carton, long id) {
        var row = row(carton);
        row.setId(id);
        row.setOrderId(215L);
        row.setCreatedAt(LocalDateTime.of(2026, 11, 25, 22, 35, 55));
        return row;
    }

    private OrderPackingDetail row(int carton) {
        var row = packing("JCD-245-9-02", "PO1", String.valueOf(carton), String.valueOf(carton), 10, 1, "{\"6\":10}");
        row.setOrderId(null); // Excel 解析器返回的明细还没有数据库订单 ID。
        return row;
    }
}
