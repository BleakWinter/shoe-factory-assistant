package com.shoefactory.assistant.controller;

import static org.assertj.core.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.shoefactory.assistant.dto.ReceivingDtos.*;
import com.shoefactory.assistant.service.ReceivingRecordService;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("receiving-test")
class ReceivingRecordIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    JdbcTemplate db;

    @Autowired
    ObjectMapper json;

    @Autowired
    ReceivingRecordService receiving;

    @Autowired
    com.shoefactory.assistant.service.ShippingNoteTaskService shipping;

    @BeforeEach
    void reset() {
        for (String table : List.of(
            "receiving_record_shipping_note",
            "receiving_record_box",
            "receiving_record",
            "shipping_note_task_item",
            "shipping_note_task",
            "order_detail_process",
            "order_packing_detail",
            "order_record_detail",
            "order_record",
            "customer_config"
        ))
            db.update("DELETE FROM " + table);
        new ResourceDatabasePopulator(new ClassPathResource("receiving-data.sql")).execute(
            Objects.requireNonNull(db.getDataSource())
        );
    }

    JsonNode postJson(String url, Object body, int code) throws Exception {
        var response = mvc
            .perform(post(url).contentType("application/json").content(json.writeValueAsBytes(body)))
            .andExpect(status().is(code))
            .andReturn();
        return json.readTree(response.getResponse().getContentAsString()).get("data");
    }

    Map<String, Object> box(long orderId, String no, int actual, String reason) {
        return Map.of("orderId", orderId, "cartonNo", no, "actualPairs", actual, "shortReason", reason);
    }

    Map<String, Object> receipt(String request, List<Map<String, Object>> boxes) {
        return Map.of("requestId", request, "operator", "联调收货员", "boxes", boxes);
    }

    long fullReceipt() throws Exception {
        return postJson(
            "/api/receiving-records",
            receipt(
                UUID.randomUUID().toString(),
                List.of(box(1, "001", 10, ""), box(1, "002", 10, ""), box(1, "003", 10, ""))
            ),
            200
        )
            .get("id")
            .asLong();
    }

    Map<String, Object> shipment(long record, String request, List<Long> detailIds) {
        return Map.of(
            "receivingRecordId",
            record,
            "receivingOrderIds",
            List.of(1),
            "requestId",
            request,
            "recipientName",
            "达为鞋业",
            "shippingDate",
            "2026-11-27",
            "items",
            detailIds
                .stream()
                .map(id -> Map.of("sourceDetailId", id, "orderId", 1))
                .toList()
        );
    }

    @Test
    void receiptIsIdempotentAndRejectsDuplicateOrInvalidBoxes() throws Exception {
        var body = receipt(
            "receipt-retry-001",
            List.of(box(1, "001", 10, ""), box(1, "002", 7, "缺码"), box(3, "001", 10, ""))
        );
        var first = postJson("/api/receiving-records", body, 200);
        assertThat(first.get("receivedBoxCount").asInt()).isEqualTo(3);
        assertThat(first.get("receivedPairs").asInt()).isEqualTo(27);
        assertThat(first.get("shortBoxCount").asInt()).isEqualTo(1);
        assertThat(postJson("/api/receiving-records", body, 200).get("id")).isEqualTo(first.get("id"));
        postJson("/api/receiving-records", receipt("another-request", List.of(box(1, "1", 10, ""))), 400);
        postJson("/api/receiving-records", receipt("receipt-retry-001", List.of(box(1, "003", 10, ""))), 400);
        postJson("/api/receiving-records", receipt("too-many-pairs", List.of(box(1, "003", 11, ""))), 400);
        postJson("/api/receiving-records", receipt("missing-reason", List.of(box(1, "003", 7, ""))), 400);
        postJson(
            "/api/receiving-records",
            receipt("same-box-twice", List.of(box(1, "003", 10, ""), box(1, "3", 10, ""))),
            400
        );
        assertThat(db.queryForObject("SELECT COUNT(*) FROM receiving_record", Integer.class)).isEqualTo(1);
    }

    @Test
    void splitReceiptsFillAndShipmentStayConsistentIncludingDeletion() throws Exception {
        long first = postJson(
            "/api/receiving-records",
            receipt(
                "split-receipt-01",
                List.of(box(1, "001", 10, ""), box(1, "002", 7, "缺码"), box(3, "001", 10, ""))
            ),
            200
        )
            .get("id")
            .asLong();
        long second = postJson(
            "/api/receiving-records",
            receipt("split-receipt-02", List.of(box(1, "003", 10, ""))),
            200
        )
            .get("id")
            .asLong();
        postJson("/api/receiving-records/" + first + "/shipping-draft", Map.of("orderIds", List.of(1)), 400);
        mvc.perform(
            put("/api/receiving-records/" + first + "/boxes/fill")
                .contentType("application/json")
                .content(json.writeValueAsBytes(Map.of("orderId", 1, "cartonNo", "002")))
        ).andExpect(status().isOk());
        assertThat(
            db.queryForObject("SELECT received_pairs FROM receiving_record WHERE id=?", Integer.class, first)
        ).isEqualTo(30);
        var draft = postJson(
            "/api/receiving-records/" + first + "/shipping-draft",
            Map.of("orderIds", List.of(1)),
            200
        );
        assertThat(draft.get("details")).hasSize(2);
        for (var detail : draft.get("details")) assertThat(detail.get("orderId").asLong()).isEqualTo(1);
        var payload = shipment(first, "shipping-retry-01", List.of(11L, 12L));
        long task = postJson("/api/shipping-note-tasks", payload, 200).get("id").asLong();
        assertThat(postJson("/api/shipping-note-tasks", payload, 200).get("id").asLong()).isEqualTo(task);
        assertThat(
            db.queryForObject("SELECT source_type FROM shipping_note_task WHERE id=?", Integer.class, task)
        ).isEqualTo(4);
        assertThat(receiving.get(first).shippedOrderIds()).containsExactly(1L);
        assertThat(receiving.get(second).shippedOrderIds()).containsExactly(1L);
        postJson("/api/shipping-note-tasks", shipment(first, "shipping-retry-02", List.of(11L, 12L)), 400);
        postJson("/api/shipping-note-tasks", Map.of("items", List.of(Map.of("sourceDetailId", 11))), 400);
        mvc.perform(
            put("/api/shipping-note-tasks/" + task)
                .contentType("application/json")
                .content("{\"items\":[{\"sourceDetailId\":11}]}")
        ).andExpect(status().isBadRequest());
        mvc.perform(delete("/api/shipping-note-tasks/" + task)).andExpect(status().isOk());
        assertThat(receiving.get(first).shippedOrderIds()).isEmpty();
        assertThat(receiving.get(second).shippedOrderIds()).isEmpty();
        assertThat(
            db.queryForObject("SELECT COUNT(*) FROM receiving_record_shipping_note", Integer.class)
        ).isZero();
        postJson("/api/receiving-records/" + first + "/shipping-draft", Map.of("orderIds", List.of(1)), 200);
    }

    @Test
    void serverRejectsPartialOrOutOfRecordShippingWithoutWritingATask() throws Exception {
        long record = fullReceipt();
        postJson("/api/shipping-note-tasks", shipment(record, "partial-shipping-01", List.of(11L)), 400);
        var wrong = new HashMap<>(shipment(record, "wrong-order-001", List.of(21L)));
        wrong.put("receivingOrderIds", List.of(2));
        postJson("/api/shipping-note-tasks", wrong, 400);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM shipping_note_task", Integer.class)).isZero();
    }

    @Test
    void draftFindsOldOrderBeyondFirstHundredAndDoesNotExpandSameNumberParts() throws Exception {
        long record = fullReceipt();
        for (int id = 10; id < 112; id++) db.update(
            "INSERT INTO order_record(id,order_no,source_type,created_at) VALUES(?,?,1,CURRENT_TIMESTAMP)",
            id,
            "RECENT-" + id
        );
        var draft = postJson(
            "/api/receiving-records/" + record + "/shipping-draft",
            Map.of("orderIds", List.of(1)),
            200
        );
        assertThat(draft.get("orders")).hasSize(1);
        assertThat(draft.get("orders").get(0).get("id").asLong()).isEqualTo(1);
        assertThat(draft.get("details")).hasSize(2);
        assertThat(draft.get("packingDetails")).hasSize(2);
    }

    @Test
    void changedPackingCannotBeShippedUsingStaleReceiptQuantities() throws Exception {
        long record = fullReceipt();
        db.update("UPDATE order_packing_detail SET total_pairs=24 WHERE id=111");
        postJson("/api/receiving-records/" + record + "/shipping-draft", Map.of("orderIds", List.of(1)), 400);
    }

    @Test
    void deletingSourceDetailCannotInvalidateReceiptOrShipment() throws Exception {
        long record = fullReceipt();
        mvc.perform(delete("/api/orders/11/detail")).andExpect(status().isBadRequest());
        assertThat(
            db.queryForObject("SELECT COUNT(*) FROM order_record_detail WHERE id=11", Integer.class)
        ).isEqualTo(1);
        postJson("/api/receiving-records/" + record + "/shipping-draft", Map.of("orderIds", List.of(1)), 200);
    }

    @Test
    void concurrentReceiptOfSameBoxIsSerialized() throws Exception {
        var pool = Executors.newFixedThreadPool(2);
        var start = new CountDownLatch(1);
        try {
            Callable<Boolean> action = () -> {
                start.await();
                try {
                    receiving.receive(
                        new Receipt(
                            UUID.randomUUID().toString(),
                            "并发",
                            List.of(new ReceiptBox(1L, "001", 10, ""))
                        )
                    );
                    return true;
                } catch (com.shoefactory.assistant.common.BusinessException ex) {
                    return false;
                }
            };
            var a = pool.submit(action);
            var b = pool.submit(action);
            start.countDown();
            assertThat(
                List.of(a.get(20, TimeUnit.SECONDS), b.get(20, TimeUnit.SECONDS))
            ).containsExactlyInAnyOrder(true, false);
            assertThat(
                db.queryForObject("SELECT COUNT(*) FROM receiving_record_box WHERE received=1", Integer.class)
            ).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void concurrentShippingCreatesExactlyOneTaskAndLink() throws Exception {
        long record = fullReceipt();
        var pool = Executors.newFixedThreadPool(2);
        var start = new CountDownLatch(1);
        try {
            Callable<Boolean> action = () -> {
                start.await();
                var request = json.convertValue(
                    shipment(record, UUID.randomUUID().toString(), List.of(11L, 12L)),
                    com.shoefactory.assistant.dto.ShippingNoteCreateRequest.class
                );
                try {
                    shipping.createShippingNoteTask(request);
                    return true;
                } catch (com.shoefactory.assistant.common.BusinessException ex) {
                    return false;
                }
            };
            var a = pool.submit(action);
            var b = pool.submit(action);
            start.countDown();
            assertThat(
                List.of(a.get(20, TimeUnit.SECONDS), b.get(20, TimeUnit.SECONDS))
            ).containsExactlyInAnyOrder(true, false);
            assertThat(db.queryForObject("SELECT COUNT(*) FROM shipping_note_task", Integer.class)).isEqualTo(
                1
            );
            assertThat(
                db.queryForObject("SELECT COUNT(*) FROM receiving_record_shipping_note", Integer.class)
            ).isEqualTo(1);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void optionalOrderFieldsAreSafeForMobileSearch() throws Exception {
        db.update("UPDATE order_record SET order_no=NULL,customer_name=NULL WHERE id=1");
        db.update("UPDATE order_record_detail SET development_no=NULL WHERE id=11");
        var response = mvc.perform(get("/api/workshop/orders")).andExpect(status().isOk()).andReturn();
        var records = json.readTree(response.getResponse().getContentAsString()).path("data").path("records");
        JsonNode order = null;
        for (var item : records) if (item.path("id").asLong() == 1) order = item;
        assertThat(order).isNotNull();
        assertThat(order.path("no").asText()).isEmpty();
        assertThat(order.path("customer").asText()).isEmpty();
        assertThat(order.path("lines").get(0).path("dev").asText()).isEmpty();
    }
}
