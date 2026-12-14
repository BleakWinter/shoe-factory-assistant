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
            "receiving_rework_box",
            "receiving_record_shipping_line",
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
        return json.readTree(response.getResponse().getContentAsByteArray()).get("data");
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
            "receivingDetailIds",
            detailIds,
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
        postJson("/api/receiving-records/" + first + "/shipping-draft", Map.of("detailIds", List.of(11L, 12L)), 400);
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
            Map.of("detailIds", List.of(11L, 12L)),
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
            db.queryForObject("SELECT COUNT(*) FROM receiving_record_shipping_line", Integer.class)
        ).isZero();
        postJson("/api/receiving-records/" + first + "/shipping-draft", Map.of("detailIds", List.of(11L, 12L)), 200);
    }

    @Test
    void reworkReturnsOnlyOneLineAcrossBatchesAndCanShipAgainExactlyOnce() throws Exception {
        var firstBody = receipt("return-first", List.of(box(1, "001", 10, ""), box(1, "003", 10, "")));
        long first = postJson("/api/receiving-records", firstBody, 200).path("id").asLong();
        long second = postJson("/api/receiving-records",
            receipt("return-second", List.of(box(1, "002", 10, ""))), 200).path("id").asLong();
        var original = postJson("/api/shipping-note-tasks",
            ledgerShipment(List.of(11L, 12L), List.of(first, second), "return-shipping"), 200);
        long id = original.path("id").asLong();
        String url = "/api/shipping-note-tasks/" + id + "/rework";
        var request = Map.of("sourceDetailId", 11, "expectedItemCount", 2, "reason", "鞋面返工");
        db.update("INSERT INTO order_detail_process(order_id,order_detail_id,process_type) VALUES " +
            "(1,11,5),(1,11,6),(1,11,7),(1,12,7)");
        postJson(url, Map.of("sourceDetailId", 21, "expectedItemCount", 2), 400);
        postJson(url, Map.of("sourceDetailId", 11, "expectedItemCount", 1), 400);
        var updated = postJson(url, request, 200);
        assertThat(updated.path("taskNo")).isEqualTo(original.path("taskNo"));
        assertThat(updated.path("totalPairs").asInt()).isEqualTo(10);
        assertThat(updated.path("totalCartonCount").asInt()).isEqualTo(1);
        assertThat(updated.path("developmentNos").asText()).isEqualTo("A103");
        assertThat(updated.path("items")).hasSize(1);
        assertThat(updated.path("items").get(0).path("sourceDetailId").asLong()).isEqualTo(12L);
        assertThat(updated.path("reworks").get(0).path("cartonNos")).hasSize(2);
        assertThat(updated.path("reworks").get(0).path("reason").asText()).isEqualTo("鞋面返工");
        assertThat(shipping.listShippingNoteTasks("26251", "A102", null, null, 1, 20).getTotal()).isOne();
        assertThat(receiving.recordsForTask(id)).containsExactly(first);
        assertThat(receiving.get(first).receivedBoxCount()).isOne();
        assertThat(receiving.get(first).receivedPairs()).isEqualTo(10);
        assertThat(receiving.get(first).orders().get(0).lines()).extracting(Line::orderDetailId).containsExactly(12L);
        assertThat(receiving.get(second).cancelled()).isTrue();
        assertThat(receiving.get(second).reworks().get(0).cartonNos()).containsExactly("002");
        assertThat(receiving.list(null, "已完成", null, null, 1, 20).getTotal()).isOne();
        assertThat(receiving.receivedLines(null, null, 1, 20).getTotal()).isOne();
        assertThat(db.queryForList("SELECT process_type FROM order_detail_process WHERE order_detail_id=11 ORDER BY process_type",
            Integer.class)).containsExactly(5, 6);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM order_detail_process WHERE order_detail_id=12", Long.class)).isOne();
        var lines = receiving.mobileOrders(null, 1, 20, true, 1L).getRecords().get(0).lines();
        assertThat(lines.get(0).boxes()).allMatch(box -> box.receivedAt() == null);
        assertThat(lines.get(0).shipped()).isFalse();
        assertThat(lines.get(1).shipped()).isTrue();
        postJson(url, request, 400);
        postJson("/api/receiving-records", firstBody, 400);
        postJson("/api/shipping-note-tasks", Map.of("items", List.of(Map.of("sourceDetailId", 11))), 400);
        long next = postJson("/api/receiving-records",
            receipt("return-again", List.of(box(1, "001", 10, ""), box(1, "002", 9, "缺双"))), 200)
            .path("id").asLong();
        postJson("/api/shipping-note-tasks", shipment(next, "return-resend", List.of(11L)), 400);
        receiving.fill(next, new Fill(1L, "002"));
        postJson("/api/shipping-note-tasks", shipment(first, "return-stale", List.of(11L)), 400);
        var replacement = postJson("/api/shipping-note-tasks", shipment(next, "return-resend", List.of(11L)), 200);
        assertThat(replacement.path("id").asLong()).isNotEqualTo(id);
        assertThat(receiving.recordsForTask(replacement.path("id").asLong())).containsExactly(next);
        postJson("/api/shipping-note-tasks", shipment(next, "return-duplicate", List.of(11L)), 400);
        assertThat(db.queryForObject("SELECT SUM(total_pairs) FROM shipping_note_task", Integer.class)).isEqualTo(30);
        assertThat(receiving.get(second).cancelled()).isTrue();
        assertThat(receiving.get(first).receivedBoxCount()).isOne();
    }

    @Test
    void reworkOfLastLineVoidsShipmentAndPreservesHistoryAfterReceivingAgain() throws Exception {
        long record = fullReceipt();
        var body = shipment(record, "return-single", List.of(11L));
        long id = postJson("/api/shipping-note-tasks", body, 200).path("id").asLong();
        String url = "/api/shipping-note-tasks/" + id;
        var returned = postJson(url + "/rework", Map.of("sourceDetailId", 11, "expectedItemCount", 1), 200);
        assertThat(returned.path("voided").asBoolean()).isTrue();
        assertThat(returned.path("developmentNos").asText()).isEqualTo("A102");
        assertThat(returned.path("invoiceNos").asText()).isEqualTo("26251");
        assertThat(returned.path("items")).isEmpty();
        assertThat(returned.path("totalPairs").asInt()).isZero();
        assertThat(receiving.recordsForTask(id)).isEmpty();
        assertThat(receiving.get(record).cancellable()).isTrue();
        assertThat(shipping.getGeneratedSummary(List.of(1L)).getGeneratedDetailIds()).isEmpty();
        assertThat(shipping.listShippingNoteTasks(null, "A102", null, null, 1, 20).getTotal()).isOne();
        mvc.perform(delete(url)).andExpect(status().isBadRequest());
        mvc.perform(put(url).contentType("application/json").content("{\"recipientName\":\"测试\"}"))
            .andExpect(status().isBadRequest());
        receiving.cancel(record);
        long newRecord = fullReceipt();
        postJson("/api/shipping-note-tasks", body, 400);
        postJson("/api/shipping-note-tasks", shipment(newRecord, "return-new", List.of(11L, 12L)), 200);
        assertThat(shipping.getShippingNoteTask(id).getReworks()).hasSize(1);
        assertThat(receiving.get(record).reworks().get(0).pairs()).isEqualTo(20);
        assertThat(receiving.get(record).orders().get(0).lines()).extracting(Line::orderDetailId).containsExactly(12L);
    }

    @Test
    void competingReworksCannotAccidentallyReturnTheLastLine() throws Exception {
        long record = fullReceipt();
        long id = postJson("/api/shipping-note-tasks", shipment(record, "return-race", List.of(11L, 12L)), 200)
            .path("id").asLong();
        var pool = Executors.newFixedThreadPool(2);
        var start = new CountDownLatch(1);
        try {
            var requests = new ArrayList<Future<Boolean>>();
            for (long detailId : List.of(11L, 12L)) {
                requests.add(pool.submit(() -> {
                    start.await();
                    try {
                        shipping.returnForRework(id, new ReworkRequest(detailId, 2, null));
                        return true;
                    } catch (com.shoefactory.assistant.common.BusinessException expected) {
                        return false;
                    }
                }));
            }
            start.countDown();
            assertThat(List.of(requests.get(0).get(20, TimeUnit.SECONDS), requests.get(1).get(20, TimeUnit.SECONDS)))
                .containsExactlyInAnyOrder(true, false);
            var updated = shipping.getShippingNoteTask(id);
            assertThat(updated.getItems()).hasSize(1);
            assertThat(updated.getReworks()).hasSize(1);
            assertThat(updated.getTotalPairs() + updated.getReworks().get(0).pairs()).isEqualTo(30);
            assertThat(receiving.get(record).receivedPairs()).isEqualTo(updated.getTotalPairs());
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void reworkIsAtomicWhenPackingChangedAndSplitsLegacyLinks() throws Exception {
        long record = fullReceipt();
        long id = postJson("/api/shipping-note-tasks", shipment(record, "return-old", List.of(11L, 12L)), 200)
            .path("id").asLong();
        db.update("DELETE FROM receiving_record_shipping_line WHERE shipping_note_task_id=?", id);
        db.update("INSERT INTO receiving_record_shipping_note(record_id,order_id,shipping_note_task_id) VALUES(?,1,?)", record, id);
        String url = "/api/shipping-note-tasks/" + id + "/rework";
        var request = Map.of("sourceDetailId", 11, "expectedItemCount", 2);
        db.update("UPDATE order_packing_detail SET total_pairs=18 WHERE id=111");
        postJson(url, request, 400);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM shipping_note_task_item", Long.class)).isEqualTo(2);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM receiving_rework_box", Long.class)).isZero();
        db.update("UPDATE order_packing_detail SET total_pairs=20 WHERE id=111");
        postJson(url, request, 200);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM receiving_record_shipping_note", Long.class)).isZero();
        assertThat(db.queryForList("SELECT order_detail_id FROM receiving_record_shipping_line", Long.class)).containsExactly(12L);
    }

    @Test
    void oneReadyLineCanShipAndOutOfRecordShippingIsRejected() throws Exception {
        long record = fullReceipt();
        postJson("/api/shipping-note-tasks", shipment(record, "partial-shipping-01", List.of(11L)), 200);
        var wrong = new HashMap<>(shipment(record, "wrong-order-001", List.of(21L)));
        wrong.put("receivingOrderIds", List.of(2));
        postJson("/api/shipping-note-tasks", wrong, 400);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM shipping_note_task", Integer.class)).isEqualTo(1);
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
            Map.of("detailIds", List.of(11L, 12L)),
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
        postJson("/api/receiving-records/" + record + "/shipping-draft", Map.of("detailIds", List.of(11L, 12L)), 400);
    }

    @Test
    void deletingSourceDetailCannotInvalidateReceiptOrShipment() throws Exception {
        long record = fullReceipt();
        mvc.perform(delete("/api/orders/11/detail")).andExpect(status().isBadRequest());
        assertThat(
            db.queryForObject("SELECT COUNT(*) FROM order_record_detail WHERE id=11", Integer.class)
        ).isEqualTo(1);
        postJson("/api/receiving-records/" + record + "/shipping-draft", Map.of("detailIds", List.of(11L, 12L)), 200);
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
                db.queryForObject("SELECT COUNT(*) FROM receiving_record_shipping_line", Integer.class)
            ).isEqualTo(2);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void invalidOrderStaysVisibleWithoutBlockingHealthyOrdersOrAllowingReceipt() throws Exception {
        var response = mvc.perform(get("/api/workshop/orders")).andExpect(status().isOk()).andReturn();
        var page = json.readTree(response.getResponse().getContentAsByteArray()).path("data");
        assertThat(page.path("total").asInt()).isEqualTo(4);
        var byId = new HashMap<Long, JsonNode>();
        page.path("records").forEach(item -> byId.put(item.path("id").asLong(), item));
        var bad = byId.get(4L);
        assertThat(bad.path("receivingError").asText()).contains("34600", "C300", "无法匹配");
        assertThat(bad.path("lines").get(0).path("dev").asText()).isEqualTo("C300-05");
        assertThat(bad.path("lines").get(0).path("boxes")).isEmpty();
        assertThat(byId.get(1L).path("receivingError").isNull()).isTrue();
        assertThat(byId.get(1L).path("lines").get(0).path("boxes")).hasSize(2);
        // The first page may contain only the invalid order; it must retain its place and total.
        var first = mvc.perform(get("/api/workshop/orders?page=1&size=1")).andExpect(status().isOk()).andReturn();
        var firstPage = json.readTree(first.getResponse().getContentAsByteArray()).path("data");
        assertThat(firstPage.path("total").asInt()).isEqualTo(4);
        assertThat(firstPage.path("records").get(0).path("id").asLong()).isEqualTo(4);
        postJson("/api/receiving-records", receipt("invalid-packing-01", List.of(box(4, "34600", 8, ""))), 400);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM receiving_record", Integer.class)).isZero();
        // Repairing source data makes the same order available on the next read.
        db.update("UPDATE order_packing_detail SET company_style_no='C300-05' WHERE id=141");
        var repaired = receiving.mobileOrders("INVALID-PACKING", 1, 20).getRecords().get(0);
        assertThat(repaired.receivingError()).isNull();
        assertThat(repaired.lines().get(0).boxes()).hasSize(2);
    }

    @Test
    void ambiguousPackingAndDuplicateCartonsAreReportedPerOrder() throws Exception {
        db.update("UPDATE order_packing_detail SET company_style_no='C300-05' WHERE id=141");
        db.update(
            "INSERT INTO order_record_detail(id,order_id,development_no,carton_start,carton_end) VALUES(42,4,'C300-05','34600','34601')"
        );
        var ambiguous = receiving.mobileOrders("INVALID-PACKING", 1, 20).getRecords().get(0);
        assertThat(ambiguous.receivingError()).contains("匹配到多条");
        db.update("DELETE FROM order_record_detail WHERE id=42");
        db.update(
            "INSERT INTO order_packing_detail(id,order_id,company_style_no,total_pairs,carton_count,carton_start,carton_end) VALUES(142,4,'C300-05',8,1,'34600','34600')"
        );
        var duplicate = receiving.mobileOrders("INVALID-PACKING", 1, 20).getRecords().get(0);
        assertThat(duplicate.receivingError()).contains("箱号重复");
        assertThat(duplicate.lines().get(0).boxes()).isEmpty();
    }

    @Test
    void databaseFailuresAreNotMaskedAsAnInvalidOrder() throws Exception {
        db.execute("ALTER TABLE receiving_record_box RENAME TO receiving_record_box_unavailable");
        try {
            mvc.perform(get("/api/workshop/orders")).andExpect(status().isInternalServerError());
        } finally {
            db.execute("ALTER TABLE receiving_record_box_unavailable RENAME TO receiving_record_box");
        }
    }


    @Test
    void cancellingOneBatchRestoresOnlyItsBoxesAndRejectsOldRetries() throws Exception {
        var body = receipt(
            "cancel-batch-01",
            List.of(box(1, "001", 10, ""), box(3, "001", 10, ""))
        );
        long first = postJson("/api/receiving-records", body, 200).path("id").asLong();
        long second = postJson(
            "/api/receiving-records",
            receipt("cancel-batch-02", List.of(box(1, "002", 7, "缺码"))),
            200
        )
            .path("id")
            .asLong();
        var cancelled = postJson("/api/receiving-records/" + first + "/cancel", Map.of(), 200);
        assertThat(cancelled.path("cancelled").asBoolean()).isTrue();
        assertThat(cancelled.path("cancellable").asBoolean()).isFalse();
        assertThat(cancelled.path("receivedBoxCount").asInt()).isEqualTo(2);
        assertThat(
            postJson("/api/receiving-records/" + first + "/cancel", Map.of(), 200)
        ).isEqualTo(cancelled);
        assertThat(receiving.get(second).receivedPairs()).isEqualTo(7);
        var order = receiving
            .mobileOrders("26251", 1, 100)
            .getRecords()
            .stream()
            .filter(o -> o.id() == 1)
            .findFirst()
            .orElseThrow();
        var boxes = order
            .lines()
            .stream()
            .flatMap(l -> l.boxes().stream())
            .toList();
        assertThat(
            boxes
                .stream()
                .filter(b -> b.no().equals("001"))
                .findFirst()
                .orElseThrow()
                .receivedAt()
        ).isNull();
        assertThat(
            boxes
                .stream()
                .filter(b -> b.no().equals("002"))
                .findFirst()
                .orElseThrow()
                .receivedAt()
        ).isNotNull();
        assertThat(receiving.list(null, "已取消", null, null, 1, 20).getRecords()).hasSize(1);
        postJson("/api/receiving-records", body, 400);
        postJson(
            "/api/receiving-records/" + first + "/shipping-draft",
            Map.of("detailIds", List.of(11L, 12L)),
            400
        );
        mvc.perform(
            put("/api/receiving-records/" + first + "/boxes/fill")
                .contentType("application/json")
                .content("{\"orderId\":1,\"cartonNo\":\"002\"}")
        ).andExpect(status().isBadRequest());
        postJson(
            "/api/receiving-records",
            receipt("cancel-batch-03", List.of(box(1, "001", 10, ""), box(3, "001", 10, ""))),
            200
        );
        assertThat(
            db.queryForObject(
                "SELECT COUNT(*) FROM receiving_record_box WHERE record_id=? AND received=1",
                Integer.class,
                first
            )
        ).isEqualTo(2);
    }

    @Test
    void cancelledHistorySurvivesChangedPackingAndNeverReactivatesOnNewShipment() throws Exception {
        long cancelled = fullReceipt();
        receiving.cancel(cancelled);
        db.update("UPDATE order_packing_detail SET company_style_no='WRONG' WHERE id=111");
        assertThat(
            receiving.get(cancelled).orders().get(0).lines().get(0).developmentNo()
        ).isEqualTo("A102");
        assertThat(receiving.get(cancelled).orders().get(0).lines().get(0).boxes()).hasSize(2);
        db.update("UPDATE order_packing_detail SET company_style_no='A102' WHERE id=111");
        long next = fullReceipt();
        postJson(
            "/api/shipping-note-tasks",
            shipment(next, "after-cancel-ship", List.of(11L, 12L)),
            200
        );
        assertThat(
            db.queryForObject(
                "SELECT status FROM receiving_record WHERE id=?",
                String.class,
                cancelled
            )
        ).isEqualTo("CANCELLED");
        assertThat(receiving.get(cancelled).cancelled()).isTrue();
        assertThat(receiving.get(next).cancellable()).isFalse();
    }

    @Test
    void shippingFromAnotherBatchBlocksCancellationUntilShipmentIsRemoved() throws Exception {
        long first = postJson(
            "/api/receiving-records",
            receipt("linked-batch-01", List.of(box(1, "001", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long second = postJson(
            "/api/receiving-records",
            receipt("linked-batch-02", List.of(box(1, "002", 10, ""), box(1, "003", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long task = postJson(
            "/api/shipping-note-tasks",
            shipment(second, "linked-cancel-ship", List.of(11L, 12L)),
            200
        )
            .path("id")
            .asLong();
        assertThat(receiving.get(first).cancellable()).isFalse();
        postJson("/api/receiving-records/" + first + "/cancel", Map.of(), 400);
        mvc.perform(delete("/api/shipping-note-tasks/" + task)).andExpect(status().isOk());
        assertThat(receiving.get(first).cancellable()).isTrue();
        postJson("/api/receiving-records/" + first + "/cancel", Map.of(), 200);
    }

    @Test
    void partialManualShipmentAlsoBlocksCancellation() throws Exception {
        long record = fullReceipt();
        postJson(
            "/api/shipping-note-tasks",
            Map.of(
                "recipientName",
                "达为鞋业",
                "shippingDate",
                "2026-11-28",
                "items",
                List.of(Map.of("sourceDetailId", 11))
            ),
            200
        );
        assertThat(receiving.get(record).shippedOrderIds()).isEmpty();
        assertThat(receiving.get(record).cancellable()).isFalse();
        postJson("/api/receiving-records/" + record + "/cancel", Map.of(), 400);
        assertThat(receiving.get(record).cancelled()).isFalse();
    }

    @Test
    void pcShipmentCreatedBeforeReceivingDoesNotBlockRecordingActualBoxes() throws Exception {
        long task = postJson(
            "/api/shipping-note-tasks",
            Map.of("items", List.of(Map.of("sourceDetailId", 11))),
            200
        ).path("id").asLong();

        var mixedBatch = receipt(
            "pc-shipped-first",
            List.of(box(1, "001", 7, "缺码"), box(1, "003", 10, ""))
        );
        var first = postJson("/api/receiving-records", mixedBatch, 200);
        long recordId = first.path("id").asLong();
        assertThat(first.path("receivedBoxCount").asInt()).isEqualTo(2);
        assertThat(first.path("receivedPairs").asInt()).isEqualTo(17);
        assertThat(first.path("shortBoxCount").asInt()).isEqualTo(1);
        assertThat(first.path("shippedDetailIds").toString()).isEqualTo("[11]");
        assertThat(first.path("cancellable").asBoolean()).isFalse();
        assertThat(postJson("/api/receiving-records", mixedBatch, 200).path("id").asLong())
            .isEqualTo(recordId);
        postJson(
            "/api/receiving-records",
            receipt("pc-shipped-duplicate", List.of(box(1, "001", 10, ""))),
            400
        );
        var second = postJson(
            "/api/receiving-records",
            receipt("pc-shipped-second-box", List.of(box(1, "002", 10, ""))),
            200
        );
        assertThat(second.path("receivedBoxCount").asInt()).isEqualTo(1);
        postJson("/api/receiving-records/" + recordId + "/shipping-draft", Map.of("detailIds", List.of(11)), 400);
        postJson("/api/receiving-records/" + recordId + "/shipping-draft", Map.of("detailIds", List.of(12)), 200);
        assertThat(db.queryForList("SELECT id FROM shipping_note_task", Long.class)).containsExactly(task);
        assertThat(db.queryForObject("SELECT COUNT(*) FROM receiving_record_shipping_line", Integer.class)).isZero();
    }

    @Test
    void cancellationAndShippingCannotBothCommit() throws Exception {
        long record = fullReceipt();
        var pool = Executors.newFixedThreadPool(2);
        var start = new CountDownLatch(1);
        try {
            var cancel = pool.submit(() -> {
                start.await();
                try {
                    receiving.cancel(record);
                    return true;
                } catch (com.shoefactory.assistant.common.BusinessException e) {
                    return false;
                }
            });
            var ship = pool.submit(() -> {
                start.await();
                var request = json.convertValue(
                    shipment(record, "cancel-ship-race", List.of(11L, 12L)),
                    com.shoefactory.assistant.dto.ShippingNoteCreateRequest.class
                );
                try {
                    shipping.createShippingNoteTask(request);
                    return true;
                } catch (com.shoefactory.assistant.common.BusinessException e) {
                    return false;
                }
            });
            start.countDown();
            boolean cancelled = cancel.get(20, TimeUnit.SECONDS),
                shipped = ship.get(20, TimeUnit.SECONDS);
            assertThat(cancelled).isNotEqualTo(shipped);
            assertThat(receiving.get(record).cancelled()).isEqualTo(cancelled);
            assertThat(
                db.queryForObject("SELECT COUNT(*) FROM shipping_note_task", Integer.class)
            ).isEqualTo(shipped ? 1 : 0);
        } finally {
            pool.shutdownNow();
        }
    }


    @Test
    void linesShipIndependentlyAndUnshippedLinesCanStillReceiveFillAndCancel() throws Exception {
        long first = postJson(
            "/api/receiving-records",
            receipt("line-first-001", List.of(box(1, "001", 10, ""), box(1, "002", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        var draft = postJson(
            "/api/receiving-records/" + first + "/shipping-draft",
            Map.of("detailIds", List.of(11)),
            200
        );
        assertThat(draft.path("details")).hasSize(1);
        assertThat(draft.path("packingDetails")).hasSize(1);
        assertThat(draft.path("details").get(0).path("id").asLong()).isEqualTo(11);
        postJson(
            "/api/receiving-records/" + first + "/shipping-draft",
            Map.of("detailIds", List.of(12)),
            400
        );
        long taskA = postJson(
            "/api/shipping-note-tasks",
            shipment(first, "line-shipment-a", List.of(11L)),
            200
        )
            .path("id")
            .asLong();
        assertThat(receiving.get(first).shippedOrderIds()).isEmpty();
        assertThat(receiving.get(first).shippedDetailIds()).containsExactly(11L);
        postJson(
            "/api/shipping-note-tasks",
            shipment(first, "line-duplicate-a", List.of(11L)),
            400
        );
        long second = postJson(
            "/api/receiving-records",
            receipt("line-second-001", List.of(box(1, "003", 7, "缺码"))),
            200
        )
            .path("id")
            .asLong();
        assertThat(receiving.get(second).cancellable()).isTrue();
        mvc.perform(
            put("/api/receiving-records/" + second + "/boxes/fill")
                .contentType("application/json")
                .content("{\"orderId\":1,\"cartonNo\":\"003\"}")
        ).andExpect(status().isOk());
        postJson(
            "/api/shipping-note-tasks",
            shipment(second, "line-shipment-b", List.of(12L)),
            200
        );
        assertThat(receiving.get(first).shippedOrderIds()).containsExactly(1L);
        assertThat(
            db.queryForObject("SELECT COUNT(*) FROM receiving_record_shipping_line", Integer.class)
        ).isEqualTo(2);
        mvc.perform(delete("/api/shipping-note-tasks/" + taskA)).andExpect(status().isOk());
        assertThat(receiving.get(first).shippedDetailIds()).containsExactly(12L);
        assertThat(receiving.get(first).cancellable()).isTrue();
        postJson("/api/receiving-records/" + first + "/cancel", Map.of(), 200);
        assertThat(receiving.get(second).cancelled()).isFalse();
        assertThat(receiving.get(second).shippedDetailIds()).containsExactly(12L);
    }

    @Test
    void aPackingSubsetCannotMakeAnIncompleteOrderLineEligible() throws Exception {
        db.update(
            "UPDATE order_packing_detail SET carton_end='001',carton_count=1,total_pairs=10 WHERE id=111"
        );
        long record = postJson(
            "/api/receiving-records",
            receipt("incomplete-line-1", List.of(box(1, "001", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        assertThat(receiving.get(record).orders().get(0).lines().get(0).readyToShip()).isFalse();
        postJson(
            "/api/receiving-records/" + record + "/shipping-draft",
            Map.of("detailIds", List.of(11)),
            400
        );
        postJson(
            "/api/shipping-note-tasks",
            shipment(record, "incomplete-line-ship", List.of(11L)),
            400
        );
    }

    @Test
    void sameStyleNumberOnTwoDetailRowsDoesNotMergeTheirEligibility() throws Exception {
        db.update("UPDATE order_record_detail SET development_no='A102' WHERE id=12");
        db.update("UPDATE order_packing_detail SET company_style_no='A102' WHERE id=112");
        long record = postJson(
            "/api/receiving-records",
            receipt("same-style-lines", List.of(box(1, "001", 10, ""), box(1, "002", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        var draft = postJson(
            "/api/receiving-records/" + record + "/shipping-draft",
            Map.of("detailIds", List.of(11)),
            200
        );
        assertThat(draft.path("details")).hasSize(1);
        postJson(
            "/api/receiving-records/" + record + "/shipping-draft",
            Map.of("detailIds", List.of(12)),
            400
        );
        postJson(
            "/api/receiving-records/" + record + "/shipping-draft",
            Map.of("detailIds", List.of(11, 11)),
            400
        );
        postJson(
            "/api/receiving-records/" + record + "/shipping-draft",
            Map.of("detailIds", List.of(21)),
            400
        );
    }

    @Test
    void legacyWholeOrderLinksRemainReadableAndDeletable() throws Exception {
        long record = fullReceipt();
        long task = postJson(
            "/api/shipping-note-tasks",
            shipment(record, "legacy-line-ship", List.of(11L, 12L)),
            200
        )
            .path("id")
            .asLong();
        db.update("DELETE FROM receiving_record_shipping_line WHERE shipping_note_task_id=?", task);
        db.update(
            "INSERT INTO receiving_record_shipping_note(record_id,order_id,shipping_note_task_id) VALUES(?,?,?)",
            record,
            1,
            task
        );
        assertThat(receiving.recordForTask(task)).isEqualTo(record);
        assertThat(shipping.getShippingNoteTask(task).getReceivingRecordId()).isEqualTo(record);
        postJson(
            "/api/shipping-note-tasks",
            shipment(record, "legacy-line-duplicate", List.of(11L)),
            400
        );
        mvc.perform(delete("/api/shipping-note-tasks/" + task)).andExpect(status().isOk());
        postJson(
            "/api/receiving-records/" + record + "/shipping-draft",
            Map.of("detailIds", List.of(11)),
            200
        );
    }

    @Test
    void differentLinesOfTheSameOrderCanBothShipConcurrently() throws Exception {
        long record = fullReceipt();
        var pool = Executors.newFixedThreadPool(2);
        var start = new CountDownLatch(1);
        try {
            var futures = new ArrayList<Future<Long>>();
            for (long detail : List.of(11L, 12L))
                futures.add(
                    pool.submit(() -> {
                        start.await();
                        var request = json.convertValue(
                            shipment(record, "concurrent-line-" + detail, List.of(detail)),
                            com.shoefactory.assistant.dto.ShippingNoteCreateRequest.class
                        );
                        return shipping.createShippingNoteTask(request).getId();
                    })
                );
            start.countDown();
            assertThat(futures.get(0).get(20, TimeUnit.SECONDS)).isNotEqualTo(
                futures.get(1).get(20, TimeUnit.SECONDS)
            );
            assertThat(receiving.get(record).shippedDetailIds()).containsExactlyInAnyOrder(
                11L,
                12L
            );
            assertThat(
                db.queryForObject("SELECT COUNT(*) FROM shipping_note_task", Integer.class)
            ).isEqualTo(2);
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void olderWholeOrderDraftRequestsRemainCompatibleDuringFrontendUpgrade() throws Exception {
        long record = fullReceipt();
        var draft = postJson(
            "/api/receiving-records/" + record + "/shipping-draft",
            Map.of("orderIds", List.of(1)),
            200
        );
        assertThat(draft.path("details")).hasSize(2);
        postJson(
            "/api/receiving-records/" + record + "/shipping-draft",
            Map.of("orderIds", List.of(1, 2)),
            400
        );
        postJson("/api/receiving-records/" + record + "/shipping-draft", Map.of(), 400);
    }


    @Test
    void recordShowsOnlyItsReceivedLinesAndKeepsMissingBoxesWithinThoseLines() throws Exception {
        long first = postJson(
            "/api/receiving-records",
            receipt("visible-record-01", List.of(box(1, "001", 7, "缺码"))),
            200
        )
            .path("id")
            .asLong();
        var record = receiving.get(first);
        assertThat(record.orders()).hasSize(1);
        assertThat(record.orders().get(0).lines()).hasSize(1);
        var line = record.orders().get(0).lines().get(0);
        assertThat(line.orderDetailId()).isEqualTo(11);
        assertThat(line.receivedInRecord()).isTrue();
        assertThat(line.boxes()).hasSize(2);
        assertThat(
            line
                .boxes()
                .stream()
                .filter(b -> !b.received())
                .map(b -> b.cartonNo())
        ).containsExactly("002");
        assertThat(line.readyToShip()).isFalse();
        receiving.cancel(first);
        assertThat(receiving.get(first).orders().get(0).lines()).hasSize(1);
        assertThat(receiving.get(first).orders().get(0).lines().get(0).boxes()).hasSize(2);
    }

    @Test
    void otherBatchesDoNotAddUnreceivedLinesToThisRecordOrItsProgress() throws Exception {
        long first = postJson(
            "/api/receiving-records",
            receipt("visible-batch-01", List.of(box(1, "001", 10, ""), box(1, "002", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long second = postJson(
            "/api/receiving-records",
            receipt("visible-batch-02", List.of(box(1, "003", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        assertThat(receiving.get(first).orders().get(0).lines())
            .extracting(l -> l.orderDetailId())
            .containsExactly(11L);
        assertThat(receiving.get(second).orders().get(0).lines())
            .extracting(l -> l.orderDetailId())
            .containsExactly(12L);
        postJson(
            "/api/shipping-note-tasks",
            shipment(first, "visible-line-shipment", List.of(11L)),
            200
        );
        assertThat(receiving.list(null, "已完成", null, null, 1, 20).getRecords())
            .extracting(r -> r.id())
            .containsExactly(first);
        assertThat(receiving.list(null, "待开单", null, null, 1, 20).getRecords())
            .extracting(r -> r.id())
            .containsExactly(second);
    }

    Map<String, Object> ledgerShipment(
        List<Long> detailIds,
        List<Long> recordIds,
        String requestId
    ) {
        var body = new HashMap<>(shipment(0, requestId, detailIds));
        body.remove("receivingRecordId");
        body.put("receivingRecordIds", recordIds);
        return body;
    }

    @Test
    void unifiedLedgerMergesBatchesTracksSourcesAndFiltersShippingState() throws Exception {
        long first = postJson(
            "/api/receiving-records",
            receipt("ledger-batch-01", List.of(box(1, "001", 10, ""), box(3, "001", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long second = postJson(
            "/api/receiving-records",
            receipt("ledger-batch-02", List.of(box(1, "002", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long third = postJson(
            "/api/receiving-records",
            receipt("ledger-batch-03", List.of(box(1, "003", 7, "缺码"))),
            200
        )
            .path("id")
            .asLong();
        var ledger = receiving.receivedLines(null, "未开单", 1, 20);
        assertThat(ledger.getTotal()).isEqualTo(3);
        var line = ledger
            .getRecords()
            .stream()
            .filter(r -> r.line().orderDetailId() == 11L)
            .findFirst()
            .orElseThrow();
        assertThat(line.receipts())
            .extracting(r -> r.recordId())
            .containsExactlyInAnyOrder(first, second);
        assertThat(line.line().boxes()).hasSize(2);
        assertThat(
            line
                .line()
                .boxes()
                .stream()
                .mapToInt(b -> b.actualPairs())
                .sum()
        ).isEqualTo(20);
        assertThat(line.line().readyToShip()).isTrue();
        assertThat(
            receiving.receivedLines(receiving.get(first).recordNo(), null, 1, 20).getTotal()
        ).isEqualTo(2);
        assertThat(receiving.receivedLines("26251", null, 1, 1).getRecords()).hasSize(1);
        var draft = postJson(
            "/api/receiving-lines/shipping-draft",
            Map.of("detailIds", List.of(11, 31)),
            200
        );
        assertThat(draft.path("recordIds")).hasSize(2);
        var body = ledgerShipment(List.of(11L, 31L), List.of(first, second), "ledger-ship-001");
        long task = postJson("/api/shipping-note-tasks", body, 200).path("id").asLong();
        assertThat(postJson("/api/shipping-note-tasks", body, 200).path("id").asLong()).isEqualTo(
            task
        );
        assertThat(
            shipping.getShippingNoteTask(task).getReceivingRecordIds()
        ).containsExactlyInAnyOrder(first, second);
        assertThat(receiving.receivedLines(null, "已开单", 1, 20).getTotal()).isEqualTo(2);
        assertThat(receiving.receivedLines(null, "未开单", 1, 20).getTotal()).isEqualTo(1);
        assertThat(receiving.get(first).cancellable()).isFalse();
        assertThat(receiving.get(second).cancellable()).isFalse();
        receiving.cancel(third);
        assertThat(receiving.receivedLines(null, "未开单", 1, 20).getTotal()).isZero();
        mvc.perform(delete("/api/shipping-note-tasks/" + task)).andExpect(status().isOk());
        assertThat(receiving.receivedLines(null, "已开单", 1, 20).getTotal()).isZero();
        assertThat(receiving.receivedLines(null, "未开单", 1, 20).getTotal()).isEqualTo(2);
        receiving.cancel(second);
        line = receiving.receivedLines("A102", null, 1, 20).getRecords().get(0);
        assertThat(line.receipts())
            .extracting(r -> r.recordId())
            .containsExactly(first);
        assertThat(line.line().readyToShip()).isFalse();
        assertThat(
            line
                .line()
                .boxes()
                .stream()
                .filter(b -> b.received())
                .count()
        ).isEqualTo(1);
    }

    @Test
    void unifiedDraftRejectsIncompleteRowsMixedCustomersAndChangedSources() throws Exception {
        long first = postJson(
            "/api/receiving-records",
            receipt("ledger-stale-01", List.of(box(1, "001", 10, ""), box(1, "002", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        postJson("/api/receiving-lines/shipping-draft", Map.of("detailIds", List.of(12)), 400);
        receiving.cancel(first);
        long next = postJson(
            "/api/receiving-records",
            receipt("ledger-stale-02", List.of(box(1, "001", 10, ""), box(1, "002", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        postJson(
            "/api/shipping-note-tasks",
            ledgerShipment(List.of(11L), List.of(first), "ledger-stale-ship"),
            400
        );
        assertThat(
            db.queryForObject("SELECT COUNT(*) FROM shipping_note_task", Integer.class)
        ).isZero();
        assertThat(
            receiving.receivedLines(receiving.get(first).recordNo(), null, 1, 20).getTotal()
        ).isZero();
        postJson(
            "/api/receiving-records",
            receipt("ledger-client-03", List.of(box(3, "001", 10, ""))),
            200
        );
        db.update("UPDATE order_record SET customer_id=2 WHERE id=3");
        postJson("/api/receiving-lines/shipping-draft", Map.of("detailIds", List.of(11, 31)), 400);
        postJson("/api/receiving-lines/shipping-draft", Map.of("detailIds", List.of(11, 11)), 400);
        postJson(
            "/api/shipping-note-tasks",
            ledgerShipment(List.of(11L), List.of(next), "ledger-valid-ship"),
            200
        );
    }

    @Test
    void unifiedLedgerRetainsBadRowsWithoutBlockingHealthyRows() throws Exception {
        fullReceipt();
        db.update("UPDATE order_packing_detail SET company_style_no='C300-05' WHERE id=141");
        postJson(
            "/api/receiving-records",
            receipt("ledger-invalid-model", List.of(box(4, "34600", 8, ""))),
            200
        );
        db.update("UPDATE order_packing_detail SET company_style_no='WRONG' WHERE id=141");
        var result = receiving.receivedLines(null, null, 1, 20);
        assertThat(result.getTotal()).isEqualTo(3);
        var bad = result
            .getRecords()
            .stream()
            .filter(r -> r.orderId() == 4)
            .findFirst()
            .orElseThrow();
        assertThat(bad.issue()).isNotBlank();
        assertThat(bad.line().readyToShip()).isFalse();
        assertThat(bad.line().boxes()).hasSize(1);
        mvc.perform(get("/api/receiving-lines?shippingStatus=错误")).andExpect(
            status().isBadRequest()
        );
    }

    @Test
    void unifiedShipmentAndCancellationCannotBothCommit() throws Exception {
        long first = postJson(
            "/api/receiving-records",
            receipt("ledger-race-01", List.of(box(1, "001", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long second = postJson(
            "/api/receiving-records",
            receipt("ledger-race-02", List.of(box(1, "002", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        var pool = Executors.newFixedThreadPool(2);
        var start = new CountDownLatch(1);
        try {
            var cancel = pool.submit(() -> {
                start.await();
                try {
                    receiving.cancel(first);
                    return true;
                } catch (com.shoefactory.assistant.common.BusinessException e) {
                    return false;
                }
            });
            var ship = pool.submit(() -> {
                start.await();
                try {
                    shipping.createShippingNoteTask(
                        json.convertValue(
                            ledgerShipment(
                                List.of(11L),
                                List.of(first, second),
                                "ledger-race-ship"
                            ),
                            com.shoefactory.assistant.dto.ShippingNoteCreateRequest.class
                        )
                    );
                    return true;
                } catch (com.shoefactory.assistant.common.BusinessException e) {
                    return false;
                }
            });
            start.countDown();
            assertThat(cancel.get(20, TimeUnit.SECONDS)).isNotEqualTo(
                ship.get(20, TimeUnit.SECONDS)
            );
        } finally {
            pool.shutdownNow();
        }
    }

    @Test
    void ledgerDatabasePaginationKeepsLatestSourcesAndLiteralSearch() throws Exception {
        long first = postJson(
            "/api/receiving-records",
            receipt("page-source-first", List.of(box(1, "001", 10, ""), box(3, "001", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long second = postJson(
            "/api/receiving-records",
            receipt("page-source-second", List.of(box(1, "002", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long third = postJson(
            "/api/receiving-records",
            receipt("page-source-third", List.of(box(1, "003", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        db.update(
            "UPDATE receiving_record SET finished_at=? WHERE id=?",
            "2026-01-01 00:00:00",
            first
        );
        db.update(
            "UPDATE receiving_record SET finished_at=? WHERE id=?",
            "2026-03-01 00:00:00",
            second
        );
        db.update(
            "UPDATE receiving_record SET finished_at=? WHERE id=?",
            "2026-02-01 00:00:00",
            third
        );
        assertThat(receiving.receivedLines(null, null, 1, 1).getRecords())
            .extracting(r -> r.line().orderDetailId())
            .containsExactly(11L);
        assertThat(receiving.receivedLines(null, null, 2, 1).getRecords())
            .extracting(r -> r.line().orderDetailId())
            .containsExactly(12L);
        var sourceSearch = receiving.receivedLines(receiving.get(first).recordNo(), null, 1, 20);
        assertThat(sourceSearch.getTotal()).isEqualTo(2);
        assertThat(sourceSearch.getRecords())
            .extracting(r -> r.line().orderDetailId())
            .containsExactly(11L, 31L);
        assertThat(sourceSearch.getRecords().get(0).receipts())
            .extracting(ReceiptSource::recordId)
            .containsExactly(second, first);
        assertThat(sourceSearch.getRecords().get(0).lastReceivedAt()).isEqualTo(
            java.time.LocalDateTime.parse("2026-03-01T00:00:00")
        );
        var clamped = receiving.receivedLines(null, null, 0, 0);
        assertThat(clamped.getPage()).isEqualTo(1);
        assertThat(clamped.getSize()).isEqualTo(1);
        assertThat(clamped.getTotal()).isEqualTo(3);
        assertThat(
            receiving.receivedLines(null, null, Integer.MAX_VALUE, 1000).getRecords()
        ).isEmpty();
        assertThat(receiving.receivedLines(null, null, 1, 1000).getSize()).isEqualTo(100);
        db.update("UPDATE order_record SET customer_name=? WHERE id=1", "Percent_%! O'Reilly");
        for (String keyword : List.of("%", "_", "!", "o'reilly", "PERCENT_%")) {
            assertThat(receiving.receivedLines(keyword, null, 1, 20).getRecords())
                .extracting(r -> r.line().orderDetailId())
                .containsExactly(11L, 12L);
        }
        receiving.cancel(second);
        assertThat(receiving.receivedLines(null, null, 1, 20).getRecords())
            .extracting(r -> r.line().orderDetailId())
            .containsExactly(12L, 31L, 11L);
        db.update("UPDATE receiving_record SET finished_at=NULL WHERE id=?", first);
        assertThat(receiving.receivedLines(null, null, 1, 20).getRecords())
            .extracting(r -> r.line().orderDetailId())
            .containsExactly(12L, 31L, 11L);
    }

    private long ledgerStatementCount() {
        return db.queryForObject(
            "SELECT COALESCE(SUM(EXECUTION_COUNT),0) FROM INFORMATION_SCHEMA.QUERY_STATISTICS " +
                "WHERE SQL_STATEMENT NOT LIKE '%INFORMATION_SCHEMA.QUERY_STATISTICS%'",
            Long.class
        );
    }

    @Test
    void ledgerQueriesStayBoundedByPageSizeAsShippedHistoryGrows() {
        int historySize = 500;
        var orderRows = new ArrayList<Object[]>();
        var detailRows = new ArrayList<Object[]>();
        var packingRows = new ArrayList<Object[]>();
        var boxRows = new ArrayList<Object[]>();
        var itemRows = new ArrayList<Object[]>();
        for (int i = 0; i < historySize; i++) {
            long orderId = 1000L + i,
                detailId = 10000L + i,
                packingId = 20000L + i;
            String style = "PERF-STYLE-" + i;
            orderRows.add(new Object[] { orderId, "PERF-" + i });
            detailRows.add(new Object[] { detailId, orderId, style });
            packingRows.add(new Object[] { packingId, orderId, style });
            boxRows.add(new Object[] { orderId, detailId, packingId, "PERF-" + i, style });
            itemRows.add(new Object[] { i + 1, orderId, detailId });
        }
        db.batchUpdate(
            "INSERT INTO order_record(id,customer_id,order_no,customer_name,source_type) VALUES(?,1,?,'性能回归',1)",
            orderRows
        );
        db.batchUpdate(
            "INSERT INTO order_record_detail(id,order_id,development_no,quantity,carton_count,carton_start,carton_end) VALUES(?,?,?,10,1,'001','001')",
            detailRows
        );
        db.batchUpdate(
            "INSERT INTO order_packing_detail(id,order_id,company_style_no,total_pairs,carton_count,carton_start,carton_end) VALUES(?,?,?,10,1,'001','001')",
            packingRows
        );
        db.update(
            "INSERT INTO receiving_record(id,record_no,status,order_count,received_box_count,received_pairs,finished_at) VALUES(1000,'PERF-RECEIPT','CLOSED',500,500,5000,'2026-01-01 00:00:00')"
        );
        db.batchUpdate(
            "INSERT INTO receiving_record_box(record_id,order_id,order_detail_id,packing_detail_id,order_no,development_no,carton_no,expected_pairs,actual_pairs,received,received_at) VALUES(1000,?,?,?,?,?,'001',10,10,1,'2026-01-01 00:00:00')",
            boxRows
        );
        db.update(
            "INSERT INTO shipping_note_task(id,task_no,customer_id,source_type,item_count,total_carton_count,total_pairs) VALUES(1000,'PERF-SHIPPING',1,1,500,500,5000)"
        );
        db.batchUpdate(
            "INSERT INTO shipping_note_task_item(task_id,line_no,order_id,source_detail_id) VALUES(1000,?,?,?)",
            itemRows
        );
        db.execute("SET QUERY_STATISTICS_MAX_ENTRIES 2000");
        db.execute("SET QUERY_STATISTICS TRUE");
        try {
            long before = ledgerStatementCount();
            var empty = receiving.receivedLines(null, "未开单", 1, 20);
            assertThat(ledgerStatementCount() - before)
                .as("empty filtered result must not enrich shipped history")
                .isLessThanOrEqualTo(4);
            assertThat(empty.getTotal()).isZero();
            assertThat(empty.getRecords()).isEmpty();
            before = ledgerStatementCount();
            var firstPage = receiving.receivedLines(null, "已开单", 1, 20);
            assertThat(ledgerStatementCount() - before)
                .as("only the current page needs order and packing data")
                .isLessThanOrEqualTo(80);
            assertThat(firstPage.getTotal()).isEqualTo(historySize);
            assertThat(firstPage.getRecords()).hasSize(20);
            assertThat(firstPage.getRecords().get(0).line().orderDetailId()).isEqualTo(10499L);
            assertThat(firstPage.getRecords().get(19).line().orderDetailId()).isEqualTo(10480L);
            assertThat(firstPage.getRecords()).allMatch(
                r ->
                    r.shippingStatus().equals("已开单") &&
                    r.issue() == null &&
                    r.receipts().size() == 1
            );
            var secondPage = receiving.receivedLines(null, "已开单", 2, 20);
            assertThat(secondPage.getTotal()).isEqualTo(historySize);
            assertThat(secondPage.getRecords().get(0).line().orderDetailId()).isEqualTo(10479L);
            before = ledgerStatementCount();
            assertThat(
                receiving.receivedLines("no-matching-receipt", "已开单", 1, 20).getTotal()
            ).isZero();
            assertThat(ledgerStatementCount() - before)
                .as("unmatched keyword must stop after counting")
                .isLessThanOrEqualTo(4);
            before = ledgerStatementCount();
            var mobile = receiving.mobileOrders(null, 1, 20);
            assertThat(ledgerStatementCount() - before)
                .as("mobile order page must batch related data")
                .isLessThanOrEqualTo(12);
            assertThat(mobile.getTotal()).isEqualTo(historySize + 4);
            assertThat(mobile.getRecords()).hasSize(20);
            assertThat(mobile.getRecords()).allMatch(
                o -> o.receivingError() == null && o.lines().get(0).shipped()
            );
            before = ledgerStatementCount();
            assertThat(receiving.mobileOrders(null, 1, 100).getRecords()).hasSize(100);
            assertThat(ledgerStatementCount() - before)
                .as("larger mobile pages must not add per-order SQL")
                .isLessThanOrEqualTo(12);
            before = ledgerStatementCount();
            assertThat(receiving.mobileOrders("no-such-order", 1, 20).getTotal()).isZero();
            assertThat(ledgerStatementCount() - before).isLessThanOrEqualTo(4);
        } finally {
            db.execute("SET QUERY_STATISTICS FALSE");
        }
    }

    @Test
    void mobileBatchKeepsDuplicateStockAndPackingErrorsWithinTheirOrder() throws Exception {
        long first = postJson(
            "/api/receiving-records",
            receipt("mobile-stock-first", List.of(box(1, "001", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long second = postJson(
            "/api/receiving-records",
            receipt("mobile-stock-second", List.of(box(3, "001", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        db.update(
            "INSERT INTO receiving_record_box(record_id,order_id,order_detail_id,packing_detail_id,order_no,development_no,carton_no,expected_pairs,actual_pairs,received,received_at) " +
                "SELECT ?,order_id,order_detail_id,packing_detail_id,order_no,development_no,carton_no,expected_pairs,actual_pairs,received,received_at FROM receiving_record_box WHERE record_id=? AND received=1",
            second,
            first
        );
        var records = receiving.mobileOrders(null, 1, 20).getRecords();
        var bad = records
            .stream()
            .filter(o -> o.id() == 1)
            .findFirst()
            .orElseThrow();
        assertThat(bad.receivingError()).contains("重复收货");
        assertThat(bad.lines()).allMatch(l -> l.boxes().isEmpty());
        var healthy = records
            .stream()
            .filter(o -> o.id() == 3)
            .findFirst()
            .orElseThrow();
        assertThat(healthy.receivingError()).isNull();
        assertThat(healthy.lines().get(0).boxes().get(0).receivedAt()).isNotBlank();
        assertThat(
            records
                .stream()
                .filter(o -> o.id() == 4)
                .findFirst()
                .orElseThrow()
                .receivingError()
        ).contains("34600");
        assertThat(receiving.mobileOrders(null, 0, 0).getSize()).isEqualTo(1);
        assertThat(receiving.mobileOrders(null, Integer.MAX_VALUE, 1000).getRecords()).isEmpty();
        assertThat(receiving.mobileOrders(null, 1, 1000).getSize()).isEqualTo(100);
    }

    @Test
    void mobileSearchFindsUnloadedStylesAndCartonsInsidePrefixedRanges() {
        db.update(
            "UPDATE order_record_detail SET development_no=?,carton_start='A-004-Z',carton_end='A-014-Z',carton_count=11,quantity=110 WHERE id=21",
            "Only_%! O'Reilly"
        );
        db.update(
            "UPDATE order_packing_detail SET company_style_no=?,carton_start='A-004-Z',carton_end='A-014-Z',carton_count=11,total_pairs=110 WHERE id=121",
            "Only_%! O'Reilly"
        );
        assertThat(receiving.mobileOrders(null, 1, 1).getRecords())
            .extracting(MobileOrder::id)
            .doesNotContain(2L);
        for (String keyword : List.of("only", "%", "_", "!", "o'reilly"))
            assertThat(receiving.mobileOrders(keyword, 1, 20).getRecords())
                .extracting(MobileOrder::id)
                .containsExactly(2L);
        assertThat(receiving.mobileOrders("009", 1, 20).getTotal()).isZero();
        for (String keyword : List.of("009", "A-009-Z", "9")) {
            var result = receiving.mobileOrders(keyword, 1, 20, true, null);
            assertThat(result.getRecords()).extracting(MobileOrder::id).containsExactly(2L);
            assertThat(result.getRecords().get(0).lines().get(0).boxes())
                .extracting(MobileBox::no)
                .contains("A-009-Z");
        }
        assertThat(receiving.mobileOrders(null, 1, 20, false, 2L).getRecords())
            .extracting(MobileOrder::id)
            .containsExactly(2L);
    }

    @Test
    void receiptHistoryPaginationAndOrderScopeKeepCancelledHistory() throws Exception {
        long first = postJson(
            "/api/receiving-records",
            receipt("history-page-first", List.of(box(1, "001", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long second = postJson(
            "/api/receiving-records",
            receipt("history-page-second", List.of(box(3, "001", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long third = postJson(
            "/api/receiving-records",
            receipt("history-page-third", List.of(box(1, "002", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        db.update(
            "UPDATE receiving_record SET finished_at='2026-01-01 00:00:00' WHERE id=?",
            first
        );
        db.update(
            "UPDATE receiving_record SET finished_at='2026-02-01 00:00:00' WHERE id=?",
            second
        );
        db.update(
            "UPDATE receiving_record SET finished_at='2026-03-01 00:00:00' WHERE id=?",
            third
        );
        var page = receiving.list(null, null, null, null, 1, 1);
        assertThat(page.getTotal()).isEqualTo(3);
        assertThat(page.getRecords())
            .extracting(r -> r.id())
            .containsExactly(third);
        assertThat(receiving.list(null, null, null, null, 2, 1).getRecords())
            .extracting(r -> r.id())
            .containsExactly(second);
        assertThat(receiving.list(null, null, null, null, 1, 20, 1L).getTotal()).isEqualTo(2);
        assertThat(receiving.list(null, null, null, null, 1, 20, 2L).getTotal()).isZero();
        assertThat(receiving.list(null, null, null, null, 1, 20, 3L).getRecords())
            .extracting(r -> r.id())
            .containsExactly(second);
        receiving.cancel(first);
        assertThat(receiving.list(null, null, null, null, 1, 20, 1L).getRecords())
            .extracting(r -> r.id())
            .containsExactly(third, first);
        assertThat(
            receiving.list(null, null, null, null, 1, 20, 1L).getRecords().get(1).cancelled()
        ).isTrue();
        mvc.perform(get("/api/receiving-records?orderId=3&page=1&size=1")).andExpect(
            status().isOk()
        );
    }

    @Test
    void receiptListDoesNotEnrichInvalidRecordsOutsideTheRequestedPage() throws Exception {
        db.update("UPDATE order_packing_detail SET company_style_no='C300-05' WHERE id=141");
        long old = postJson(
            "/api/receiving-records",
            receipt("old-invalid-history", List.of(box(4, "34600", 8, ""))),
            200
        )
            .path("id")
            .asLong();
        db.update("UPDATE receiving_record SET finished_at='2000-01-01 00:00:00' WHERE id=?", old);
        db.update("UPDATE order_packing_detail SET company_style_no='WRONG' WHERE id=141");
        long current = fullReceipt();
        var page = receiving.list(null, null, null, null, 1, 1);
        assertThat(page.getTotal()).isEqualTo(2);
        assertThat(page.getRecords())
            .extracting(r -> r.id())
            .containsExactly(current);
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


    @Test
    void receiptStatusFiltersUseLiveShipmentsBeforePagination() throws Exception {
        long first = fullReceipt();
        long other = postJson(
            "/api/receiving-records",
            receipt("status-other", List.of(box(2, "004", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        long cancelled = postJson(
            "/api/receiving-records",
            receipt("status-cancelled", List.of(box(3, "001", 10, ""))),
            200
        )
            .path("id")
            .asLong();
        receiving.cancel(cancelled);
        db.update(
            "UPDATE receiving_record SET status='CLOSED',finished_at='2026-01-01 00:00:00' WHERE id=?",
            first
        );
        db.update(
            "UPDATE receiving_record SET finished_at='2026-02-01 00:00:00' WHERE id=?",
            other
        );
        var pending = receiving.list(null, "待开单", null, null, 1, 1);
        assertThat(pending.getTotal()).isEqualTo(2);
        assertThat(pending.getRecords())
            .extracting(r -> r.id())
            .containsExactly(other);
        assertThat(receiving.list(null, "待开单", null, null, 2, 1).getRecords())
            .extracting(r -> r.id())
            .containsExactly(first);
        assertThat(receiving.list(null, "已完成", null, null, 1, 20).getTotal()).isZero();
        assertThat(receiving.list(null, "已取消", null, null, 1, 20).getRecords())
            .extracting(r -> r.id())
            .containsExactly(cancelled);
        assertThat(receiving.list(null, "待开单", null, null, 1, 20, 2L).getRecords())
            .extracting(r -> r.id())
            .containsExactly(other);
        assertThat(
            receiving
                .list(
                    null,
                    "待开单",
                    java.time.LocalDate.of(2026, 2, 1),
                    java.time.LocalDate.of(2026, 2, 1),
                    1,
                    20
                )
                .getRecords()
        )
            .extracting(r -> r.id())
            .containsExactly(other);
        long taskA = postJson(
            "/api/shipping-note-tasks",
            shipment(first, "status-ship-a", List.of(11L)),
            200
        )
            .path("id")
            .asLong();
        assertThat(receiving.list(null, "部分开单", null, null, 1, 20).getRecords())
            .extracting(r -> r.id())
            .containsExactly(first);
        assertThat(receiving.list(null, "待开单", null, null, 1, 20).getRecords())
            .extracting(r -> r.id())
            .containsExactly(other);
        long taskB = postJson(
            "/api/shipping-note-tasks",
            shipment(first, "status-ship-b", List.of(12L)),
            200
        )
            .path("id")
            .asLong();
        // A stale stored status must not hide a live completed receipt.
        db.update("UPDATE receiving_record SET status='RECEIVED' WHERE id=?", first);
        assertThat(receiving.list(null, "已完成", null, null, 1, 20).getRecords())
            .extracting(r -> r.id())
            .containsExactly(first);
        assertThat(receiving.list(null, "部分开单", null, null, 1, 20).getTotal()).isZero();
        mvc.perform(
            get("/api/receiving-records")
                .param("status", "已完成")
                .param("page", "1")
                .param("size", "1")
        ).andExpect(status().isOk());
        mvc.perform(delete("/api/shipping-note-tasks/" + taskA)).andExpect(status().isOk());
        assertThat(receiving.list(null, "部分开单", null, null, 1, 20).getRecords())
            .extracting(r -> r.id())
            .containsExactly(first);
        mvc.perform(delete("/api/shipping-note-tasks/" + taskB)).andExpect(status().isOk());
        assertThat(receiving.list(null, "待开单", null, null, 1, 20).getTotal()).isEqualTo(2);
        assertThat(receiving.list(null, "unknown", null, null, 1, 20).getTotal()).isZero();
    }

    @Test
    void receiptStatusFiltersKeepLegacyPackingResolution() throws Exception {
        long first = fullReceipt();
        postJson(
            "/api/shipping-note-tasks",
            shipment(first, "legacy-status-ship", List.of(11L)),
            200
        );
        db.update(
            "UPDATE receiving_record_box SET order_detail_id=NULL WHERE record_id=? AND order_detail_id=11",
            first
        );
        assertThat(receiving.get(first).orders().get(0).lines()).hasSize(2);
        assertThat(receiving.list(null, "部分开单", null, null, 1, 20).getRecords())
            .extracting(r -> r.id())
            .containsExactly(first);
        assertThat(receiving.list(null, "待开单", null, null, 1, 20).getTotal()).isZero();
    }

    @Test
    void receiptStatusFilteringDoesNotEnrichHistoryOutsideThePage() throws Exception {
        long current = fullReceipt();
        var rows = new ArrayList<Object[]>();
        long base = current + 1000;
        for (int i = 0; i < 500; i++) rows.add(new Object[] { base + i, "FILTER-HISTORY-" + i });
        db.batchUpdate(
            "INSERT INTO receiving_record(id,record_no,status,finished_at) VALUES(?,?,'CANCELLED','2020-01-01 00:00:00')",
            rows
        );
        db.execute("SET QUERY_STATISTICS_MAX_ENTRIES 2000");
        db.execute("SET QUERY_STATISTICS TRUE");
        try {
            long before = ledgerStatementCount();
            var pending = receiving.list(null, "待开单", null, null, 1, 20);
            assertThat(pending.getTotal()).isEqualTo(1);
            assertThat(pending.getRecords())
                .extracting(r -> r.id())
                .containsExactly(current);
            assertThat(ledgerStatementCount() - before).isLessThanOrEqualTo(35);
            before = ledgerStatementCount();
            var history = receiving.list(null, "已取消", null, null, 2, 20);
            assertThat(history.getTotal()).isEqualTo(500);
            assertThat(history.getRecords()).hasSize(20);
            assertThat(history.getRecords().get(0).id()).isEqualTo(base + 479);
            assertThat(history.getRecords()).allMatch(r -> r.cancelled());
            assertThat(ledgerStatementCount() - before).isLessThanOrEqualTo(50);
            before = ledgerStatementCount();
            assertThat(receiving.list(null, "已完成", null, null, 1, 20).getTotal()).isZero();
            assertThat(ledgerStatementCount() - before).isLessThanOrEqualTo(3);
        } finally {
            db.execute("SET QUERY_STATISTICS FALSE");
        }
    }

    @Test
    void styleShipmentsMatchExactDetailsAcrossPartsAndCustomers() throws Exception {
        db.update("UPDATE order_record_detail SET development_no='A102' WHERE id IN (21,31)");
        db.update("UPDATE order_packing_detail SET company_style_no='A102' WHERE id IN (121,131)");
        db.update(
            "INSERT INTO customer_config(id,code,name,recipient_name,input_mode,enabled) VALUES(2,'OTHER','其他厂','其他厂','EXCEL',1)"
        );
        db.update("UPDATE order_record SET customer_id=2,customer_name='其他厂' WHERE id=3");
        long first = postJson(
            "/api/shipping-note-tasks",
            Map.of(
                "shippingDate",
                "2026-11-26",
                "items",
                List.of(
                    Map.of("sourceDetailId", 11, "orderId", 1),
                    Map.of("sourceDetailId", 12, "orderId", 1)
                )
            ),
            200
        )
            .path("id")
            .asLong();
        long second = postJson(
            "/api/shipping-note-tasks",
            Map.of(
                "shippingDate",
                "2026-11-27",
                "items",
                List.of(Map.of("sourceDetailId", 21, "orderId", 2))
            ),
            200
        )
            .path("id")
            .asLong();
        long other = postJson(
            "/api/shipping-note-tasks",
            Map.of(
                "shippingDate",
                "2026-11-28",
                "items",
                List.of(Map.of("sourceDetailId", 31, "orderId", 3))
            ),
            200
        )
            .path("id")
            .asLong();
        // Association uses the source detail, never the head's fuzzy invoice/style display strings.
        db.update(
            "UPDATE shipping_note_task SET invoice_nos='OLD-SNAPSHOT',development_nos='OLD-SNAPSHOT' WHERE id=?",
            first
        );
        db.update(
            "INSERT INTO shipping_note_task_item(task_id,line_no,order_id,source_detail_id) VALUES(?,3,1,11)",
            first
        );
        db.update(
            "INSERT INTO shipping_note_task(id,task_no,customer_id,source_type) VALUES(90000,'MANUAL-MARK',1,3)"
        );
        db.update(
            "INSERT INTO shipping_note_task_item(task_id,line_no,order_id,source_detail_id) VALUES(90000,1,1,11)"
        );
        var pageOne = json
            .readTree(
                mvc
                    .perform(
                        get("/api/orders/styles/shipping-notes")
                            .param("key", "a102")
                            .param("orderNo", "26251")
                            .param("customerId", "1")
                            .param("size", "1")
                    )
                    .andExpect(status().isOk())
                    .andReturn()
                    .getResponse()
                    .getContentAsString()
            )
            .path("data");
        assertThat(pageOne.path("total").asLong()).isEqualTo(2);
        assertThat(pageOne.path("records")).hasSize(1);
        assertThat(pageOne.path("records").get(0).path("id").asLong()).isEqualTo(second);
        var pageTwo = json
            .readTree(
                mvc
                    .perform(
                        get("/api/orders/styles/shipping-notes")
                            .param("key", "A102")
                            .param("orderNo", "26251")
                            .param("page", "2")
                            .param("size", "1")
                    )
                    .andExpect(status().isOk())
                    .andReturn()
                    .getResponse()
                    .getContentAsString()
            )
            .path("data");
        assertThat(pageTwo.path("total").asLong()).isEqualTo(2);
        assertThat(pageTwo.path("records").get(0).path("id").asLong()).isEqualTo(first);
        var customerTwo = json
            .readTree(
                mvc
                    .perform(
                        get("/api/orders/styles/shipping-notes")
                            .param("key", "A102")
                            .param("customerId", "2")
                    )
                    .andExpect(status().isOk())
                    .andReturn()
                    .getResponse()
                    .getContentAsString()
            )
            .path("data");
        assertThat(customerTwo.path("total").asLong()).isEqualTo(1);
        assertThat(customerTwo.path("records").get(0).path("id").asLong()).isEqualTo(other);
        var otherStyle = json
            .readTree(
                mvc
                    .perform(get("/api/orders/styles/shipping-notes").param("key", "A103"))
                    .andExpect(status().isOk())
                    .andReturn()
                    .getResponse()
                    .getContentAsString()
            )
            .path("data");
        assertThat(otherStyle.path("total").asLong()).isEqualTo(1);
        assertThat(otherStyle.path("records").get(0).path("id").asLong()).isEqualTo(first);
        mvc.perform(get("/api/orders/styles/shipping-notes").param("key", "A10")).andExpect(
            status().isBadRequest()
        );
        mvc.perform(delete("/api/shipping-note-tasks/" + second)).andExpect(status().isOk());
        assertThat(shipping.listForOrderDetails(List.of(21L), 1, 20).getTotal()).isZero();
        assertThat(shipping.listForOrderDetails(List.of(11L), 1, 20).getRecords())
            .extracting(r -> r.getId())
            .containsExactly(first);
    }

    @Test
    void styleShipmentsNeverReturnUnrelatedTasksForEmptyDetailScope() throws Exception {
        postJson(
            "/api/shipping-note-tasks",
            Map.of("items", List.of(Map.of("sourceDetailId", 11, "orderId", 1))),
            200
        );
        assertThat(shipping.listForOrderDetails(List.of(), 0, 1000).getRecords()).isEmpty();
        assertThat(shipping.listForOrderDetails(List.of(), 0, 1000).getSize()).isEqualTo(100);
        assertThat(shipping.listForOrderDetails(List.of(-1L, 0L), 1, 20).getTotal()).isZero();
        var empty = json
            .readTree(
                mvc
                    .perform(get("/api/orders/styles/shipping-notes").param("key", "A103"))
                    .andExpect(status().isOk())
                    .andReturn()
                    .getResponse()
                    .getContentAsString()
            )
            .path("data");
        assertThat(empty.path("total").asLong()).isZero();
        assertThat(empty.path("records")).isEmpty();
    }

    @Test
    void styleShipmentPaginationDoesNotLoadFullTasksOrCountDuplicateMatches() {
        var tasks = new ArrayList<Object[]>();
        var items = new ArrayList<Object[]>();
        long base = 100000;
        for (int i = 0; i < 1000; i++) {
            tasks.add(new Object[] { base + i, "STYLE-HISTORY-" + i });
            items.add(new Object[] { base + i, i % 2 == 0 ? 11 : 12 });
        }
        db.batchUpdate(
            "INSERT INTO shipping_note_task(id,task_no,customer_id,source_type,shipping_date) VALUES(?,?,1,1,'2026-11-28')",
            tasks
        );
        db.batchUpdate(
            "INSERT INTO shipping_note_task_item(task_id,line_no,order_id,source_detail_id) VALUES(?,1,1,?)",
            items
        );
        db.update(
            "INSERT INTO shipping_note_task_item(task_id,line_no,order_id,source_detail_id) VALUES(?,2,1,11)",
            base + 998
        );
        db.execute("SET QUERY_STATISTICS_MAX_ENTRIES 2000");
        db.execute("SET QUERY_STATISTICS TRUE");
        try {
            long before = ledgerStatementCount();
            var result = shipping.listForOrderDetails(List.of(11L, 11L), 2, 20);
            assertThat(result.getTotal()).isEqualTo(500);
            assertThat(result.getRecords()).hasSize(20);
            assertThat(result.getRecords().get(0).getId()).isEqualTo(base + 958);
            assertThat(result.getRecords()).allMatch(r -> r.getItems().isEmpty());
            // Include connection/transaction setup in the constant budget, never per-task enrichment.
            assertThat(ledgerStatementCount() - before).isLessThanOrEqualTo(5);
        } finally {
            db.execute("SET QUERY_STATISTICS FALSE");
        }
    }
}
