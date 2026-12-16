package com.shoefactory.assistant.service;

import com.shoefactory.assistant.dto.DevelopmentNoOptionResponse;
import com.shoefactory.assistant.dto.OrderRecordDetailResponse;
import com.shoefactory.assistant.dto.OrderRecordResponse;
import com.shoefactory.assistant.dto.OrderStyleSummaryResponse;
import com.shoefactory.assistant.dto.OrderStatisticsResponse;
import com.shoefactory.assistant.dto.OrderUploadResponse;
import com.shoefactory.assistant.dto.OrderPackingDetailResponse;
import com.shoefactory.assistant.dto.PageResponse;
import org.springframework.web.multipart.MultipartFile;

import java.nio.file.Path;
import java.time.LocalDate;
import java.util.List;

public interface OrderService {

    // 上传订单 Excel，保存原稿、解析主表和明细。
    OrderUploadResponse uploadOrderSource(MultipartFile file);

    // 在已有流水号下追加一份独立订单，保留原订单和原打印任务。
    OrderUploadResponse appendOrderSource(Long orderId, MultipartFile file);

    OrderUploadResponse reuploadOrderSource(Long orderId, MultipartFile file);

    // 查询订单主表，页面订单列表和打印列表都以它为入口。
    PageResponse<OrderRecordResponse> listOrders(
            String orderNo,
            String developmentNos,
            String recognitionStatus,
            Integer unfinishedProcessType,
            Long customerId,
            Integer sourceType,
            long page,
            long size
    );

    List<DevelopmentNoOptionResponse> listDevelopmentNoOptions();

    PageResponse<OrderStyleSummaryResponse> listOrderStyles(
            String orderNo, String developmentNos, String recognitionStatus,
            Long customerId, String shipmentStatus, long page, long size);

    OrderStyleSummaryResponse getOrderStyle(String key, String orderNo, Long customerId, String shipmentStatus);

    OrderStatisticsResponse getOrderStatistics();
    OrderRecordResponse getOrder(Long id);
    OrderStatisticsResponse getOrderStatistics(Long customerId);

    List<OrderStatisticsResponse.UnshippedStyleStatistic> listUnshippedStylesThrough(
            Long customerId, LocalDate deliveryDateThrough);

    OrderRecordResponse recognizeOrder(Long orderId);

    OrderRecordResponse recognizePacking(Long orderId);

    // 查询某个订单下的明细，并附带每条明细的处理状态。
    List<OrderRecordDetailResponse> listOrderDetails(Long orderId);

    // 查询某个订单下的装箱单明细。
    List<OrderPackingDetailResponse> listOrderPackingDetails(Long orderId);

    // 查询某一条订单明细匹配到的装箱单明细。
    List<OrderPackingDetailResponse> listMatchingPackingDetails(Long detailId);

    // 加载某一行订单明细对应的鞋图。
    Path loadOrderDetailImage(Long detailId);

    // 加载某一行装箱单明细对应的鞋图。
    Path loadOrderPackingDetailImage(Long detailId);

    Boolean removeOrderDetailById(Long id);
}
