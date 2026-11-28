package com.shoefactory.assistant.controller;

import com.shoefactory.assistant.common.ApiResponse;
import com.shoefactory.assistant.dto.OrderStyleResponse;
import com.shoefactory.assistant.dto.PageResponse;
import com.shoefactory.assistant.dto.ShippingNoteTaskResponse;
import com.shoefactory.assistant.service.OrderService;
import com.shoefactory.assistant.service.ShippingNoteTaskService;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class OrderStyleShipmentController {
    private final OrderService orders;
    private final ShippingNoteTaskService shipments;

    public OrderStyleShipmentController(OrderService orders, ShippingNoteTaskService shipments) {
        this.orders = orders;
        this.shipments = shipments;
    }

    @GetMapping("/api/orders/styles/shipping-notes")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public ApiResponse<PageResponse<ShippingNoteTaskResponse>> list(
            @RequestParam String key,
            @RequestParam(required = false) String orderNo,
            @RequestParam(required = false) Long customerId,
            @RequestParam(defaultValue = "1") long page,
            @RequestParam(defaultValue = "20") long size
    ) {
        // Resolve the same normalized style and order/customer scope as the source list.
        var style = orders.getOrderStyle(key, orderNo, customerId, "ALL");
        return ApiResponse.ok(shipments.listForOrderDetails(
                style.orders().stream().map(OrderStyleResponse::detailId).toList(), page, size));
    }
}
