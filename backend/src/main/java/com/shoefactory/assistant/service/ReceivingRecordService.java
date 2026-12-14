package com.shoefactory.assistant.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.shoefactory.assistant.common.BusinessException;
import com.shoefactory.assistant.dto.*;
import com.shoefactory.assistant.dto.ReceivingDtos.*;
import com.shoefactory.assistant.dto.ReceivingDtos.Record;
import com.shoefactory.assistant.entity.*;
import com.shoefactory.assistant.mapper.*;
import com.shoefactory.assistant.util.FileStorageUtil;
import com.shoefactory.assistant.util.PackingDetailMatchUtil;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;

/** 每条记录保存本批实收；订单的齐套状态汇总历次收货，避免跨批次重复收/重复出。 */
@Service
public class ReceivingRecordService {

    private final JdbcTemplate db;
    private final NamedParameterJdbcTemplate namedDb;
    private final OrderRecordMapper orders;
    private final OrderRecordDetailMapper details;
    private final OrderPackingDetailMapper packing;
    private static final Pattern CARTON = Pattern.compile("^(.*?)(\\d+)([^\\d]*)$");
    private static final Set<String> REASONS = Set.of("缺码", "无外箱", "缺双", "待补货", "其他");

    public ReceivingRecordService(
        JdbcTemplate db,
        OrderRecordMapper orders,
        OrderRecordDetailMapper details,
        OrderPackingDetailMapper packing
    ) {
        this.db = db;
        this.namedDb = new NamedParameterJdbcTemplate(db);
        this.orders = orders;
        this.details = details;
        this.packing = packing;
    }

    private record Expected(String no, int pairs, OrderRecordDetail detail, OrderPackingDetail packing) {}

    private record Received(
        long id,
        long recordId,
        long packingId,
        int expected,
        int actual,
        String reason,
        LocalDateTime at
    ) {}

    private static String clean(String s) {
        return s == null ? "" : s.trim();
    }

    private static int number(Integer n) {
        return n == null ? 0 : n;
    }

    private static String key(String no) {
        var match = CARTON.matcher(clean(no));
        if (!match.matches()) throw new BusinessException("箱号格式无法识别：" + no);
        return (
            match.group(1).toUpperCase(Locale.ROOT) +
            Long.parseLong(match.group(2)) +
            match.group(3).toUpperCase(Locale.ROOT)
        );
    }

    public void lockOrders(Collection<Long> ids) {
        for (long id : new TreeSet<>(ids)) {
            if (orders.selectForUpdate(id) == null) throw new BusinessException("订单不存在：" + id);
        }
    }

    private OrderRecord order(long id) {
        var order = orders.selectById(id);
        if (order == null) throw new BusinessException("订单不存在：" + id);
        return order;
    }

    private List<OrderRecordDetail> orderDetails(long id) {
        return details.selectList(
            new LambdaQueryWrapper<OrderRecordDetail>()
                .eq(OrderRecordDetail::getOrderId, id)
                .orderByAsc(OrderRecordDetail::getId)
        );
    }

    private List<OrderPackingDetail> orderPacking(long id) {
        return packing.selectList(
            new LambdaQueryWrapper<OrderPackingDetail>()
                .eq(OrderPackingDetail::getOrderId, id)
                .orderByAsc(OrderPackingDetail::getId)
        );
    }

    private LinkedHashMap<String, Expected> expected(long orderId) {
        return expected(orderId, orderDetails(orderId), orderPacking(orderId));
    }

    private LinkedHashMap<String, Expected> expected(
        long orderId,
        List<OrderRecordDetail> lines,
        List<OrderPackingDetail> packingRows
    ) {
        var result = new LinkedHashMap<String, Expected>();
        for (var pack : packingRows) {
            var matches = lines
                .stream()
                .filter(d -> PackingDetailMatchUtil.isMatchingPackingDetail(d, pack))
                .toList();
            if (matches.size() != 1) throw new BusinessException(
                "订单 " +
                    order(orderId).getOrderNo() +
                    " 的装箱行（箱 " +
                    clean(pack.getCartonStart()) +
                    "，款号 " +
                    clean(pack.getCompanyStyleNo()) +
                    "）" +
                    (matches.isEmpty() ? "无法匹配订单明细" : "匹配到多条订单明细") +
                    "，请先在 PC 修正"
            );
            var start = CARTON.matcher(clean(pack.getCartonStart()));
            var end = CARTON.matcher(
                clean(pack.getCartonEnd()).isEmpty()
                    ? clean(pack.getCartonStart())
                    : clean(pack.getCartonEnd())
            );
            if (
                !start.matches() ||
                !end.matches() ||
                !start.group(1).equalsIgnoreCase(end.group(1)) ||
                !start.group(3).equalsIgnoreCase(end.group(3))
            ) throw new BusinessException("装箱箱号范围不合法");
            long from = Long.parseLong(start.group(2)),
                to = Long.parseLong(end.group(2));
            long count = to - from + 1;
            if (
                count <= 0 || count > 10000 || count != number(pack.getCartonCount())
            ) throw new BusinessException("箱号范围与箱数不一致，请先在 PC 修正");
            int total = number(pack.getTotalPairs());
            if (total <= 0) total =
                OrderPackingDetailResponse.from(pack)
                    .getSizeQuantities()
                    .values()
                    .stream()
                    .mapToInt(Integer::intValue)
                    .sum() * (int) count;
            if (total <= 0 || total % count != 0) throw new BusinessException(
                "每箱应装双数不明确，请先拆分装箱行"
            );
            int width = start.group(2).length();
            for (long n = from; n <= to; n++) {
                String no =
                    start.group(1) +
                    String.format(Locale.ROOT, "%0" + width + "d", n) +
                    start.group(3);
                if (
                    result.putIfAbsent(
                        key(no),
                        new Expected(no, total / (int) count, matches.get(0), pack)
                    ) != null
                ) throw new BusinessException("同一订单箱号重复：" + no + "，请先在 PC 修正");
            }
        }
        return result;
    }

    private Map<String, Received> received(long orderId) {
        var result = new LinkedHashMap<String, Received>();
        db.query(
            "SELECT b.* FROM receiving_record_box b JOIN receiving_record r ON r.id=b.record_id WHERE b.order_id=? AND b.received=1 AND r.status<>'CANCELLED' ORDER BY b.id",
            rs -> {
                String k = key(rs.getString("carton_no"));
                var item = new Received(
                    rs.getLong("id"),
                    rs.getLong("record_id"),
                    rs.getLong("packing_detail_id"),
                    rs.getInt("expected_pairs"),
                    rs.getInt("actual_pairs"),
                    rs.getString("short_reason"),
                    rs.getTimestamp("received_at").toLocalDateTime()
                );
                if (result.putIfAbsent(k, item) != null) throw new BusinessException(
                    "同一箱存在重复收货数据，请先核对"
                );
            },
            orderId
        );
        return result;
    }

    private boolean matches(Expected e, Received r) {
        return r != null && r.packingId() == e.packing().getId() && r.expected() == e.pairs();
    }


    private boolean lineReady(
        OrderRecordDetail detail,
        Map<String, Expected> expected,
        Map<String, Received> received
    ) {
        var boxes = expected
            .entrySet()
            .stream()
            .filter(e -> e.getValue().detail().getId().equals(detail.getId()))
            .toList();
        if (boxes.isEmpty()) return false;
        if (
            number(detail.getCartonCount()) > 0 && boxes.size() != detail.getCartonCount()
        ) return false;
        int pairs = LedgerDataService.quantity(detail);
        if (
            pairs > 0 &&
            boxes
                .stream()
                .mapToInt(e -> e.getValue().pairs())
                .sum() != pairs
        ) return false;
        return boxes.stream().allMatch(e -> {
            var stock = received.get(e.getKey());
            return matches(e.getValue(), stock) && stock.actual() == e.getValue().pairs();
        });
    }

    private boolean detailHasShipping(long detailId) {
        return (
            db.queryForObject(
                "SELECT COUNT(*) FROM shipping_note_task_item WHERE source_detail_id=?",
                Long.class,
                detailId
            ) > 0
        );
    }

    private boolean batchHasShipping(long recordId) {
        return (
            db.queryForObject(
                "SELECT COUNT(*) FROM receiving_record_box b JOIN shipping_note_task_item i ON i.order_id=b.order_id AND (i.source_detail_id=b.order_detail_id OR b.order_detail_id IS NULL) WHERE b.record_id=? AND b.received=1",
                Long.class,
                recordId
            ) > 0
        );
    }

    private List<Long> shippedDetails(long orderId) {
        return db.queryForList(
            "SELECT DISTINCT source_detail_id FROM shipping_note_task_item WHERE order_id=? AND source_detail_id IS NOT NULL",
            Long.class,
            orderId
        );
    }

    private boolean shipped(long id) {
        var ids = orderDetails(id).stream().map(OrderRecordDetail::getId).collect(Collectors.toSet());
        if (ids.isEmpty()) return false;
        var actual = db.queryForList(
            "SELECT DISTINCT source_detail_id FROM shipping_note_task_item WHERE order_id=?",
            Long.class,
            id
        );
        return actual.containsAll(ids);
    }

    private String fingerprint(Receipt receipt) {
        try {
            var sorted = receipt
                .boxes()
                .stream()
                .sorted(Comparator.comparing(ReceiptBox::orderId).thenComparing(b -> key(b.cartonNo())))
                .toList();
            String canonical = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(
                List.of(clean(receipt.operator()), sorted)
            );
            return HexFormat.of().formatHex(
                MessageDigest.getInstance("SHA-256").digest(canonical.getBytes(StandardCharsets.UTF_8))
            );
        } catch (Exception ex) {
            throw new BusinessException("收货请求格式不合法");
        }
    }

    private Long replay(String requestId, String hash) {
        var found = db.queryForList(
            "SELECT id, request_hash, status FROM receiving_record WHERE request_id=? FOR UPDATE",
            requestId
        );
        if (found.isEmpty()) return null;
        if (!hash.equals(found.get(0).get("request_hash"))) throw new BusinessException(
            "同一收货请求号不能用于不同的收货内容"
        );
        if ("CANCELLED".equals(found.get(0).get("status"))) throw new BusinessException(
            "这次收货已取消，请刷新后重新收货"
        );
        long id = ((Number) found.get(0).get("id")).longValue();
        if (!recordReworks(id).isEmpty()) throw new BusinessException("这次收货有款已退回，请刷新后重新收货");
        return id;
    }

    @Transactional
    public Record receive(Receipt receipt) {
        var ids = receipt.boxes().stream().map(ReceiptBox::orderId).distinct().sorted().toList();
        lockOrders(ids);
        Long existing = replay(receipt.requestId(), fingerprint(receipt));
        if (existing != null) return get(existing);
        var selected = new LinkedHashMap<Long, Map<String, ReceiptBox>>();
        for (var box : receipt.boxes()) {
            if (
                selected
                    .computeIfAbsent(box.orderId(), i -> new LinkedHashMap<>())
                    .putIfAbsent(key(box.cartonNo()), box) != null
            ) throw new BusinessException("本次收货包含重复箱号");
        }
        var all = new LinkedHashMap<Long, LinkedHashMap<String, Expected>>();
        for (long id : ids) {
            if (!Integer.valueOf(1).equals(order(id).getSourceType())) throw new BusinessException(
                "当前收货仅支持 Excel 订单"
            );
            var expected = expected(id);
            var old = received(id);
            // PC 出货单可以提前开，货到了仍需保留实收记录。
            var blockedDetails = new HashSet<>(db.queryForList(
                "SELECT DISTINCT i.source_detail_id FROM shipping_note_task_item i " +
                    "JOIN shipping_note_task t ON t.id=i.task_id " +
                    "WHERE i.order_id=? AND i.source_detail_id IS NOT NULL AND t.source_type<>1",
                Long.class,
                id
            ));
            all.put(id, expected);
            for (var entry : selected.get(id).entrySet()) {
                var e = expected.get(entry.getKey());
                var b = entry.getValue();
                if (e == null) throw new BusinessException("订单中不存在箱号：" + b.cartonNo());
                if (blockedDetails.contains(e.detail().getId())) throw new BusinessException(
                    "这个款已开出货单，不能再收货"
                );
                if (old.containsKey(entry.getKey())) throw new BusinessException(
                    "箱 " + e.no() + " 已收货，请刷新后重试"
                );
                if (b.actualPairs() > e.pairs()) throw new BusinessException("实收双数不能超过应装双数");
                if (
                    b.actualPairs() < e.pairs() && !REASONS.contains(clean(b.shortReason()))
                ) throw new BusinessException("未满箱必须填写有效原因");
            }
        }
        var now = LocalDateTime.now();
        var holder = new GeneratedKeyHolder();
        db.update(connection -> {
            var ps = connection.prepareStatement(
                "INSERT INTO receiving_record(record_no,request_id,request_hash,status,order_count,operator,finished_at) VALUES(?,?,?,'RECEIVED',?,?,?)",
                new String[] { "id" }
            );
            ps.setString(1, FileStorageUtil.newBusinessNo("R"));
            ps.setString(2, receipt.requestId());
            ps.setString(3, fingerprint(receipt));
            ps.setInt(4, ids.size());
            ps.setString(5, clean(receipt.operator()));
            ps.setObject(6, now);
            return ps;
        }, holder);
        long recordId = Objects.requireNonNull(holder.getKey()).longValue();
        int pairs = 0,
            shorts = 0;
        for (long id : ids)
            for (var entry : all.get(id).entrySet()) {
                var e = entry.getValue();
                var b = selected.get(id).get(entry.getKey());
                int actual = b == null ? 0 : b.actualPairs();
                boolean shortBox = b != null && actual < e.pairs();
                if (b != null) {
                    pairs += actual;
                    if (shortBox) shorts++;
                }
                db.update(
                    "INSERT INTO receiving_record_box(record_id,order_id,order_detail_id,packing_detail_id,order_no,development_no,carton_no,expected_pairs,actual_pairs,received,short_reason,operator,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    recordId,
                    id,
                    e.detail().getId(),
                    e.packing().getId(),
                    order(id).getOrderNo(),
                    e.detail().getDevelopmentNo(),
                    e.no(),
                    e.pairs(),
                    actual,
                    b == null ? 0 : 1,
                    shortBox ? clean(b.shortReason()) : null,
                    clean(receipt.operator()),
                    b == null ? null : now
                );
            }
        db.update(
            "UPDATE receiving_record SET received_box_count=?,received_pairs=?,short_box_count=? WHERE id=?",
            receipt.boxes().size(),
            pairs,
            shorts,
            recordId
        );
        return get(recordId);
    }

    private List<Long> recordOrders(long recordId) {
        return db.queryForList(
            "SELECT DISTINCT order_id FROM receiving_record_box WHERE record_id=? ORDER BY order_id",
            Long.class,
            recordId
        );
    }


    private Set<Long> receivedDetailIds(long recordId) {
        return new HashSet<>(
            db.queryForList(
                "SELECT DISTINCT order_detail_id FROM receiving_record_box WHERE record_id=? AND received=1 AND order_detail_id IS NOT NULL",
                Long.class,
                recordId
            )
        );
    }

    public Record get(long id) {
        var rows = db.queryForList(
            "SELECT r.*, (SELECT COUNT(*) FROM receiving_record_box b JOIN receiving_rework_box w ON w.box_id=b.id " +
            "WHERE b.record_id=r.id) AS returned_count FROM receiving_record r WHERE r.id=?", id);
        if (rows.isEmpty()) throw new BusinessException("收货记录不存在：" + id);
        var head = rows.get(0);
        if ("CANCELLED".equals(head.get("status"))) return cancelledRecord(id, head);
        var result = new ArrayList<Order>();
        var receivedDetails = receivedDetailIds(id);
        boolean cancellable = !batchHasShipping(id);
        var shipped = new ArrayList<Long>();
        var shippedDetailIds = new ArrayList<Long>();
        for (long orderId : recordOrders(id)) {
            var order = order(orderId);
            var stock = received(orderId);
            var detailShipments = shippedDetails(orderId);
            var lines = new LinkedHashMap<Long, List<Box>>();
            var models = expected(orderId);
            for (var entry : models.entrySet()) {
                var e = entry.getValue();
                var r = stock.get(entry.getKey());
                boolean valid = matches(e, r);
                lines
                    .computeIfAbsent(e.detail().getId(), k -> new ArrayList<>())
                    .add(
                        new Box(
                            valid ? r.id() : 0,
                            e.no(),
                            e.pairs(),
                            valid ? r.actual() : 0,
                            valid,
                            valid ? r.reason() : null,
                            valid ? r.at() : null,
                            valid ? r.recordId() : null
                        )
                    );
            }
            var detailMap = orderDetails(orderId)
                .stream()
                .collect(Collectors.toMap(OrderRecordDetail::getId, d -> d));
            // A missing packing line must never make an order appear complete.
            var view = detailMap
                .values()
                .stream()
                .sorted(Comparator.comparing(OrderRecordDetail::getId))
                .filter(
                    d ->
                        receivedDetails.contains(d.getId()) ||
                        lines
                            .getOrDefault(d.getId(), List.of())
                            .stream()
                            .anyMatch(
                                box ->
                                    box.received() &&
                                    Long.valueOf(id).equals(box.receivedRecordId())
                            )
                )
                .map(d ->
                    new Line(
                        orderId + "-" + d.getId(),
                        d.getDevelopmentNo(),
                        d.getId(),
                        null,
                        lines.getOrDefault(d.getId(), List.of()),
                        !detailShipments.contains(d.getId()) && lineReady(d, models, stock),
                        true
                    )
                )
                .toList();
            if (view.isEmpty()) continue;
            result.add(new Order(orderId, order.getOrderNo(), order.getCustomerName(), view));
            if (shipped(orderId)) shipped.add(orderId);
            shippedDetailIds.addAll(detailShipments);
        }
        return new Record(
            id,
            (String) head.get("record_no"),
            (String) head.get("operator"),
            time(head.get("finished_at")),
            time(head.get("created_at")),
            ((Number) head.get("received_box_count")).intValue(),
            ((Number) head.get("received_pairs")).intValue(),
            ((Number) head.get("short_box_count")).intValue(),
            shipped,
            shippedDetailIds,
            result,
            recordReworks(id, head),
            false,
            cancellable
        );
    }

    private Record cancelledRecord(long recordId, Map<String, Object> head) {
        var result = new ArrayList<Order>();
        for (long orderId : recordOrders(recordId)) {
            var rows = db.queryForList(
                "SELECT * FROM receiving_record_box WHERE record_id=? AND order_id=? " +
                    "AND NOT EXISTS (SELECT 1 FROM receiving_rework_box w WHERE w.box_id=receiving_record_box.id) ORDER BY id",
                recordId,
                orderId
            );
            if (rows.stream().noneMatch(row -> ((Number) row.get("received")).intValue() == 1)) continue;
            var boxes = new LinkedHashMap<Long, List<Box>>();
            var developmentNos = new HashMap<Long, String>();
            for (var row : rows) {
                long boxId = ((Number) row.get("id")).longValue();
                long detailId =
                    row.get("order_detail_id") == null
                        ? -boxId
                        : ((Number) row.get("order_detail_id")).longValue();
                boolean received = ((Number) row.get("received")).intValue() == 1;
                developmentNos.putIfAbsent(detailId, clean((String) row.get("development_no")));
                boxes
                    .computeIfAbsent(detailId, k -> new ArrayList<>())
                    .add(
                        new Box(
                            boxId,
                            (String) row.get("carton_no"),
                            ((Number) row.get("expected_pairs")).intValue(),
                            ((Number) row.get("actual_pairs")).intValue(),
                            received,
                            (String) row.get("short_reason"),
                            time(row.get("received_at")),
                            received ? recordId : null
                        )
                    );
            }
            var order = orders.selectById(orderId);
            result.add(
                new Order(
                    orderId,
                    order == null ? (String) rows.get(0).get("order_no") : order.getOrderNo(),
                    order == null ? "" : order.getCustomerName(),
                    boxes
                        .entrySet()
                        .stream()
                        .filter(e -> e.getValue().stream().anyMatch(Box::received))
                        .map(e ->
                            new Line(
                                orderId + "-" + e.getKey(),
                                developmentNos.get(e.getKey()),
                                e.getKey() > 0 ? e.getKey() : null,
                                null,
                                e.getValue(),
                                false,
                                true
                            )
                        )
                        .toList()
                )
            );
        }
        return new Record(
            recordId,
            (String) head.get("record_no"),
            (String) head.get("operator"),
            time(head.get("finished_at")),
            time(head.get("created_at")),
            ((Number) head.get("received_box_count")).intValue(),
            ((Number) head.get("received_pairs")).intValue(),
            ((Number) head.get("short_box_count")).intValue(),
            List.of(),
            List.of(),
            result,
            recordReworks(recordId, head),
            true,
            false
        );
    }

    private void requireActive(long recordId) {
        var status = db.queryForList(
            "SELECT status FROM receiving_record WHERE id=?",
            String.class,
            recordId
        );
        if (status.isEmpty()) throw new BusinessException("收货记录不存在：" + recordId);
        if ("CANCELLED".equals(status.get(0))) throw new BusinessException(
            "收货记录已取消，不能补满或开出货单"
        );
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Record cancel(long recordId) {
        // Follow the same order-lock order as receipt, filling and shipping operations.
        var ids = recordOrders(recordId);
        lockOrders(ids);
        var rows = db.queryForList(
            "SELECT status FROM receiving_record WHERE id=? FOR UPDATE",
            String.class,
            recordId
        );
        if (rows.isEmpty()) throw new BusinessException("收货记录不存在：" + recordId);
        if ("CANCELLED".equals(rows.get(0))) return get(recordId);
        if (batchHasShipping(recordId)) throw new BusinessException(
            "这条记录中已有款开出货单，请先在 PC 处理对应出货单，再取消收货"
        );
        db.update("UPDATE receiving_record SET status='CANCELLED' WHERE id=?", recordId);
        return get(recordId);
    }

    private static LocalDateTime time(Object value) {
        if (value instanceof LocalDateTime t) return t;
        return value == null ? null : ((java.sql.Timestamp) value).toLocalDateTime();
    }

    public PageResponse<Record> list(
        String keyword,
        String status,
        LocalDate start,
        LocalDate end,
        int page,
        int size
    ) {
        return list(keyword, status, start, end, page, size, null);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResponse<Record> list(
        String keyword,
        String status,
        LocalDate start,
        LocalDate end,
        int page,
        int size,
        Long orderId
    ) {
        if (start != null && end != null && start.isAfter(end)) throw new BusinessException(
            "开始日期不能晚于结束日期"
        );
        var params = new HashMap<String, Object>();
        String where = " WHERE 1=1";
        if (start != null) {
            where += " AND r.finished_at>=:start";
            params.put("start", start.atStartOfDay());
        }
        if (end != null) {
            where += " AND r.finished_at<:end";
            params.put("end", end.plusDays(1).atStartOfDay());
        }
        if (orderId != null) {
            where +=
                " AND EXISTS(SELECT 1 FROM receiving_record_box b WHERE b.record_id=r.id AND b.order_id=:orderId " +
                "AND (b.received=1 OR EXISTS(SELECT 1 FROM receiving_rework_box w WHERE w.box_id=b.id)))";
            params.put("orderId", orderId);
        }
        String q = clean(keyword).toLowerCase(Locale.ROOT);
        String requestedStatus = clean(status);
        // Legacy boxes without a detail ID need the packing-based resolution performed by get().
        boolean legacyStatus =
            q.isEmpty() &&
            !requestedStatus.isEmpty() &&
            !"已取消".equals(requestedStatus) &&
            namedDb.queryForObject(
                "SELECT COUNT(*) FROM receiving_record r" +
                    where +
                    " AND r.status<>'CANCELLED' AND EXISTS(SELECT 1 FROM receiving_record_box legacy_box " +
                    "WHERE legacy_box.record_id=r.id AND legacy_box.received=1 AND legacy_box.order_detail_id IS NULL)",
                params,
                Long.class
            ) > 0;
        if (q.isEmpty() && !legacyStatus) {
            where += recordStatusFilter(requestedStatus);
            page = Math.max(1, page);
            size = Math.max(1, Math.min(100, size));
            long total = namedDb.queryForObject(
                "SELECT COUNT(*) FROM receiving_record r" + where,
                params,
                Long.class
            );
            var response = new PageResponse<Record>();
            response.setPage(page);
            response.setSize(size);
            response.setTotal(total);
            response.setRecords(List.of());
            long offset = (long) (page - 1) * size;
            if (offset >= total) return response;
            params.put("limit", size);
            params.put("offset", offset);
            response.setRecords(
                namedDb
                    .queryForList(
                        "SELECT r.id FROM receiving_record r" +
                            where +
                            " ORDER BY r.finished_at DESC,r.id DESC LIMIT :limit OFFSET :offset",
                        params,
                        Long.class
                    )
                    .stream()
                    .map(this::get)
                    .toList()
            );
            return response;
        }
        // Keep the existing live status/keyword behavior for the PC's legacy batch filters.
        var records = namedDb
            .queryForList(
                "SELECT r.id FROM receiving_record r" +
                    where +
                    " ORDER BY r.finished_at DESC,r.id DESC",
                params,
                Long.class
            )
            .stream()
            .map(this::get)
            .filter(r -> clean(status).isEmpty() || status.equals(status(r)))
            .filter(
                r ->
                    q.isEmpty() ||
                    (
                        r.recordNo() +
                        " " +
                        clean(r.operator()) +
                        " " +
                        r.reworks().stream().map(w -> w.orderNo() + " " + w.developmentNo() + " " + w.taskNo())
                            .collect(Collectors.joining(" ")) +
                        " " +
                        r
                            .orders()
                            .stream()
                            .map(
                                o ->
                                    o.orderNo() +
                                    " " +
                                    clean(o.customerName()) +
                                    " " +
                                    o
                                        .lines()
                                        .stream()
                                        .map(Line::developmentNo)
                                        .collect(Collectors.joining(" "))
                            )
                            .collect(Collectors.joining(" "))
                    )
                        .toLowerCase(Locale.ROOT)
                        .contains(q)
            )
            .toList();
        return page(records, page, size);
    }


    private static String recordStatusFilter(String status) {
        if (status.isEmpty()) return "";
        if ("已取消".equals(status)) return " AND r.status='CANCELLED'";
        // Use live shipment items, including manual and historical shipments, rather than cached head status.
        String lines =
            "SELECT 1 FROM receiving_record_box status_box " +
            "JOIN order_record_detail status_detail ON status_detail.id=status_box.order_detail_id " +
            "AND status_detail.order_id=status_box.order_id " +
            "WHERE status_box.record_id=r.id AND status_box.received=1";
        String shipped =
            "EXISTS(SELECT 1 FROM shipping_note_task_item status_item " +
            "WHERE status_item.order_id=status_box.order_id AND status_item.source_detail_id=status_detail.id)";
        String hasShipped = "EXISTS(" + lines + " AND " + shipped + ")";
        String hasUnshipped = "EXISTS(" + lines + " AND NOT " + shipped + ")";
        return switch (status) {
            case "待开单" -> " AND r.status<>'CANCELLED' AND NOT " + hasShipped;
            case "部分开单" -> " AND r.status<>'CANCELLED' AND " +
                hasShipped +
                " AND " +
                hasUnshipped;
            case "已完成" -> " AND r.status<>'CANCELLED' AND " +
                hasShipped +
                " AND NOT " +
                hasUnshipped;
            default -> " AND 1=0";
        };
    }

    private static String status(Record r) {
        if (r.cancelled()) return "已取消";
        var detailIds = r
            .orders()
            .stream()
            .flatMap(o -> o.lines().stream())
            .map(Line::orderDetailId)
            .filter(Objects::nonNull)
            .toList();
        long shipped = detailIds.stream().filter(r.shippedDetailIds()::contains).count();
        return !detailIds.isEmpty() && shipped == detailIds.size()
            ? "已完成"
            : shipped == 0
              ? "待开单"
              : "部分开单";
    }

    private static <T> PageResponse<T> page(List<T> rows, int page, int size) {
        page = Math.max(1, page);
        size = Math.max(1, Math.min(100, size));
        int from = (int) Math.min((long) (page - 1) * size, rows.size());
        var result = new PageResponse<T>();
        result.setRecords(rows.subList(from, Math.min(from + size, rows.size())));
        result.setTotal(rows.size());
        result.setPage(page);
        result.setSize(size);
        return result;
    }

    @Transactional
    public Record fill(long recordId, Fill request) {
        lockOrders(List.of(request.orderId()));
        requireActive(recordId);
        if (!recordOrders(recordId).contains(request.orderId())) throw new BusinessException(
            "订单不属于该收货记录"
        );
        var e = expected(request.orderId()).get(key(request.cartonNo()));
        if (e != null) checkNotReturned(recordId, e.detail().getId());
        if (e != null && detailHasShipping(e.detail().getId())) throw new BusinessException("这个款已开出货单，不能再补满");
        var r = received(request.orderId()).get(key(request.cartonNo()));
        if (e == null || !matches(e, r)) throw new BusinessException(
            "只能补满已收货的箱子，请先处理缺箱或装箱数据变化"
        );
        db.update(
            "UPDATE receiving_record_box SET actual_pairs=expected_pairs,short_reason=NULL WHERE id=?",
            r.id()
        );
        db.update(
            "UPDATE receiving_record SET received_pairs=(SELECT COALESCE(SUM(actual_pairs),0) FROM receiving_record_box WHERE record_id=? AND received=1),short_box_count=(SELECT COUNT(*) FROM receiving_record_box WHERE record_id=? AND received=1 AND actual_pairs<expected_pairs) WHERE id=?",
            r.recordId(),
            r.recordId(),
            r.recordId()
        );
        return get(recordId);
    }


    @Transactional(readOnly = true, isolation = Isolation.READ_COMMITTED)
    public Draft legacyDraft(long recordId, List<Long> orderIds) {
        if (
            orderIds == null ||
            orderIds.isEmpty() ||
            orderIds.size() > 100 ||
            orderIds.stream().anyMatch(id -> id == null || id <= 0) ||
            new HashSet<>(orderIds).size() != orderIds.size()
        ) throw new BusinessException("请选择有效的订单");
        if (
            !new HashSet<>(recordOrders(recordId)).containsAll(orderIds)
        ) throw new BusinessException("请选择该收货记录中的订单");
        return draft(
            recordId,
            orderIds
                .stream()
                .flatMap(id -> orderDetails(id).stream())
                .map(OrderRecordDetail::getId)
                .toList()
        );
    }

    @Transactional(readOnly = true, isolation = Isolation.READ_COMMITTED)
    public Draft draft(long recordId, List<Long> detailIds) {
        var selected = selectedDetails(detailIds);
        validateShipping(recordId, selected);
        var orderIds = selected.stream().map(OrderRecordDetail::getOrderId).distinct().toList();
        var packingDetails = orderIds
            .stream()
            .flatMap(id -> orderPacking(id).stream())
            .filter(p ->
                selected
                    .stream()
                    .anyMatch(d -> PackingDetailMatchUtil.isMatchingPackingDetail(d, p))
            )
            .toList();
        return new Draft(
            recordId,
            get(recordId).recordNo(),
            List.of(recordId),
            orderIds,
            detailIds,
            orderIds
                .stream()
                .map(id -> OrderRecordResponse.from(order(id)))
                .toList(),
            selected
                .stream()
                .map(d -> OrderRecordDetailResponse.from(d, List.of()))
                .toList(),
            packingDetails.stream().map(OrderPackingDetailResponse::from).toList()
        );
    }

    private List<OrderRecordDetail> selectedDetails(List<Long> detailIds) {
        if (
            detailIds == null ||
            detailIds.isEmpty() ||
            detailIds.size() > 100 ||
            detailIds.stream().anyMatch(id -> id == null || id <= 0) ||
            new HashSet<>(detailIds).size() != detailIds.size()
        ) throw new BusinessException("请选择有效的款明细行");
        var selected = detailIds.stream().map(details::selectById).toList();
        if (selected.stream().anyMatch(Objects::isNull)) throw new BusinessException(
            "所选款明细不存在"
        );
        return selected;
    }

    /** Caller holds all selected order locks before creating a shipment. */
    public void validateShipping(long recordId, List<OrderRecordDetail> selected) {
        if (recordId > 0) requireActive(recordId);
        if (
            selected == null ||
            selected.isEmpty() ||
            selected.size() > 100 ||
            selected.stream().map(OrderRecordDetail::getId).distinct().count() != selected.size()
        ) throw new BusinessException("请选择有效的款明细行");
        Set<Long> allowedOrders = recordId > 0 ? new HashSet<>(recordOrders(recordId)) : null;
        var customers = new HashSet<Long>();
        var grouped = selected
            .stream()
            .collect(Collectors.groupingBy(OrderRecordDetail::getOrderId));
        for (long orderId : new TreeSet<>(grouped.keySet())) {
            if (allowedOrders != null && !allowedOrders.contains(orderId)) throw new BusinessException(
                "请选择该收货记录中的款明细行"
            );
            customers.add(order(orderId).getCustomerId());
            var expected = expected(orderId);
            var received = received(orderId);
            for (var detail : grouped.get(orderId)) {
                if (recordId > 0) checkNotReturned(recordId, detail.getId());
                if (detailHasShipping(detail.getId())) throw new BusinessException(
                    "所选款已开出货单，请刷新后重试"
                );
                if (!lineReady(detail, expected, received)) throw new BusinessException(
                    "所选款尚有缺箱、未满箱或装箱明细不完整，不能开单"
                );
            }
        }
        if (customers.size() > 1) throw new BusinessException("不同工厂客户的款明细请分别开出货单");
    }

    private void checkNotReturned(long recordId, long detailId) {
        if (db.queryForObject(
            "SELECT COUNT(*) FROM receiving_record_box b JOIN receiving_rework_box w ON w.box_id=b.id " +
            "WHERE b.record_id=? AND b.order_detail_id=?", Long.class, recordId, detailId
        ) > 0) throw new BusinessException("该款已退回重做，请使用重新收货后的记录");
    }

    private Map<Long, List<ReceiptSource>> sources(Collection<Long> detailIds) {
        var result = new HashMap<Long, List<ReceiptSource>>();
        if (detailIds.isEmpty()) return result;
        namedDb.query(
            "SELECT b.order_detail_id,r.id,r.record_no,r.finished_at,r.operator,COUNT(*) AS box_count,SUM(b.actual_pairs) AS pairs " +
                "FROM receiving_record_box b JOIN receiving_record r ON r.id=b.record_id " +
                "WHERE b.order_detail_id IN (:ids) AND b.received=1 AND r.status<>'CANCELLED' " +
                "GROUP BY b.order_detail_id,r.id,r.record_no,r.finished_at,r.operator " +
                "ORDER BY r.finished_at DESC,r.id DESC",
            Map.of("ids", detailIds),
            rs -> {
                var at = rs.getTimestamp("finished_at");
                result
                    .computeIfAbsent(rs.getLong("order_detail_id"), id -> new ArrayList<>())
                    .add(
                        new ReceiptSource(
                            rs.getLong("id"),
                            rs.getString("record_no"),
                            at == null ? null : at.toLocalDateTime(),
                            rs.getString("operator"),
                            rs.getInt("box_count"),
                            rs.getInt("pairs")
                        )
                    );
            }
        );
        return result;
    }

    private List<ReceiptSource> sources(long detailId) {
        return sources(List.of(detailId)).getOrDefault(detailId, List.of());
    }

    private Line ledgerLine(
        OrderRecordDetail detail,
        Map<String, Expected> expected,
        Map<String, Received> stock,
        boolean shipped
    ) {
        var boxes = expected
            .entrySet()
            .stream()
            .filter(e -> e.getValue().detail().getId().equals(detail.getId()))
            .map(e -> {
                var r = stock.get(e.getKey());
                boolean valid = matches(e.getValue(), r);
                return new Box(
                    valid ? r.id() : 0,
                    e.getValue().no(),
                    e.getValue().pairs(),
                    valid ? r.actual() : 0,
                    valid,
                    valid ? r.reason() : null,
                    valid ? r.at() : null,
                    valid ? r.recordId() : null
                );
            })
            .toList();
        return new Line(
            detail.getOrderId() + "-" + detail.getId(),
            detail.getDevelopmentNo(),
            detail.getId(),
            null,
            boxes,
            !shipped && lineReady(detail, expected, stock),
            true
        );
    }

    private Line ledgerSnapshot(OrderRecordDetail detail) {
        var boxes = db.query(
            "SELECT b.* FROM receiving_record_box b JOIN receiving_record r ON r.id=b.record_id WHERE b.order_detail_id=? AND b.received=1 AND r.status<>'CANCELLED' ORDER BY b.id",
            (rs, n) ->
                new Box(
                    rs.getLong("id"),
                    rs.getString("carton_no"),
                    rs.getInt("expected_pairs"),
                    rs.getInt("actual_pairs"),
                    true,
                    rs.getString("short_reason"),
                    rs.getTimestamp("received_at").toLocalDateTime(),
                    rs.getLong("record_id")
                ),
            detail.getId()
        );
        return new Line(
            detail.getOrderId() + "-" + detail.getId(),
            detail.getDevelopmentNo(),
            detail.getId(),
            null,
            boxes,
            false,
            true
        );
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResponse<ReceivedLine> receivedLines(
        String keyword,
        String shippingStatus,
        int page,
        int size
    ) {
        if (
            !clean(shippingStatus).isEmpty() && !Set.of("未开单", "已开单").contains(shippingStatus)
        ) throw new BusinessException("请选择已开单或未开单");
        page = Math.max(1, page);
        size = Math.max(1, Math.min(100, size));
        long offset = (long) (page - 1) * size;
        var params = new HashMap<String, Object>();
        String from =
            " FROM receiving_record_box b JOIN receiving_record r ON r.id=b.record_id " +
            "JOIN order_record_detail d ON d.id=b.order_detail_id JOIN order_record o ON o.id=d.order_id " +
            "WHERE b.received=1 AND r.status<>'CANCELLED'";
        if (!clean(shippingStatus).isEmpty()) {
            from +=
                " AND " +
                ("未开单".equals(shippingStatus) ? "NOT " : "") +
                "EXISTS(SELECT 1 FROM shipping_note_task_item i WHERE i.source_detail_id=d.id)";
        }
        String q = clean(keyword).toLowerCase(Locale.ROOT);
        if (!q.isEmpty()) {
            params.put(
                "keyword",
                "%" + q.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%"
            );
            // Search all receipt sources without changing the latest-receipt ordering or returned sources.
            from +=
                " AND d.id IN (SELECT matched_details.order_detail_id FROM (" +
                "SELECT DISTINCT search_box.order_detail_id FROM receiving_record_box search_box " +
                "JOIN receiving_record search_record ON search_record.id=search_box.record_id " +
                "JOIN order_record_detail search_detail ON search_detail.id=search_box.order_detail_id " +
                "JOIN order_record search_order ON search_order.id=search_detail.order_id " +
                "WHERE search_box.received=1 AND search_record.status<>'CANCELLED' " +
                "AND LOWER(CONCAT(COALESCE(search_order.order_no,''),' ',COALESCE(search_order.customer_name,''),' '," +
                "COALESCE(search_detail.development_no,''),' ',search_record.record_no,' ',COALESCE(search_record.operator,''))) " +
                "LIKE :keyword ESCAPE '!') matched_details)";
        }
        long total = namedDb.queryForObject(
            "SELECT COUNT(DISTINCT d.id)" + from,
            params,
            Long.class
        );
        var response = new PageResponse<ReceivedLine>();
        response.setPage(page);
        response.setSize(size);
        response.setTotal(total);
        response.setRecords(List.of());
        if (offset >= total) return response;

        // Filter and paginate before loading packing models; history outside this page needs no enrichment.
        params.put("limit", size);
        params.put("offset", offset);
        var ids = namedDb.queryForList(
            "SELECT d.id" +
                from +
                " GROUP BY d.id " +
                "ORDER BY CASE WHEN MAX(r.finished_at) IS NULL THEN 1 ELSE 0 END,MAX(r.finished_at) DESC,d.id DESC " +
                "LIMIT :limit OFFSET :offset",
            params,
            Long.class
        );
        if (ids.isEmpty()) return response;
        var pageDetails = details
            .selectBatchIds(ids)
            .stream()
            .collect(Collectors.toMap(OrderRecordDetail::getId, d -> d));
        var orderIds = pageDetails
            .values()
            .stream()
            .map(OrderRecordDetail::getOrderId)
            .distinct()
            .toList();
        var pageOrders = orders
            .selectBatchIds(orderIds)
            .stream()
            .collect(Collectors.toMap(OrderRecord::getId, o -> o));
        var receiptsByDetail = sources(ids);
        var shippedIds = new HashSet<>(
            namedDb.queryForList(
                "SELECT DISTINCT source_detail_id FROM shipping_note_task_item WHERE source_detail_id IN (:ids)",
                Map.of("ids", ids),
                Long.class
            )
        );
        var models = new HashMap<Long, Map<String, Expected>>();
        var stocks = new HashMap<Long, Map<String, Received>>();
        var issues = new HashMap<Long, String>();
        var result = new ArrayList<ReceivedLine>();
        for (long id : ids) {
            var detail = pageDetails.get(id);
            long orderId = detail.getOrderId();
            var order = pageOrders.get(orderId);
            if (!models.containsKey(orderId) && !issues.containsKey(orderId)) {
                try {
                    models.put(orderId, expected(orderId));
                    stocks.put(orderId, received(orderId));
                } catch (BusinessException ex) {
                    issues.put(orderId, ex.getMessage());
                }
            }
            boolean shipped = shippedIds.contains(id);
            var receipts = receiptsByDetail.getOrDefault(id, List.of());
            String issue = issues.get(orderId);
            var line =
                issue == null
                    ? ledgerLine(detail, models.get(orderId), stocks.get(orderId), shipped)
                    : ledgerSnapshot(detail);
            if (line.boxes().isEmpty()) {
                line = ledgerSnapshot(detail);
                issue = "装箱信息已变化，请先核对";
            }
            var last = receipts
                .stream()
                .map(ReceiptSource::receivedAt)
                .filter(Objects::nonNull)
                .max(LocalDateTime::compareTo)
                .orElse(null);
            result.add(
                new ReceivedLine(
                    orderId,
                    order.getOrderNo(),
                    order.getCustomerName(),
                    line,
                    shipped ? "已开单" : "未开单",
                    receipts,
                    last,
                    issue
                )
            );
        }
        response.setRecords(result);
        return response;
    }

    @Transactional(readOnly = true, isolation = Isolation.READ_COMMITTED)
    public Draft receivedLinesDraft(List<Long> detailIds) {
        var selected = selectedDetails(detailIds);
        validateShipping(0, selected);
        var recordIds = validateReceivedSources(selected, null);
        var orderIds = selected.stream().map(OrderRecordDetail::getOrderId).distinct().toList();
        var packingDetails = orderIds
            .stream()
            .flatMap(id -> orderPacking(id).stream())
            .filter(p ->
                selected
                    .stream()
                    .anyMatch(d -> PackingDetailMatchUtil.isMatchingPackingDetail(d, p))
            )
            .toList();
        return new Draft(
            0,
            "收货明细",
            recordIds,
            orderIds,
            detailIds,
            orderIds
                .stream()
                .map(id -> OrderRecordResponse.from(order(id)))
                .toList(),
            selected
                .stream()
                .map(d -> OrderRecordDetailResponse.from(d, List.of()))
                .toList(),
            packingDetails.stream().map(OrderPackingDetailResponse::from).toList()
        );
    }

    public List<Long> validateReceivedSources(
        List<OrderRecordDetail> selected,
        List<Long> requested
    ) {
        var ids = selected
            .stream()
            .flatMap(d -> sources(d.getId()).stream())
            .map(ReceiptSource::recordId)
            .distinct()
            .sorted()
            .toList();
        if (ids.isEmpty()) throw new BusinessException("所选款没有有效收货记录");
        if (
            requested != null &&
            (requested.size() != ids.size() || !new HashSet<>(requested).equals(new HashSet<>(ids)))
        ) throw new BusinessException("收货来源已变化，请刷新明细后重新选择");
        return ids;
    }

    public List<Long> recordsForTask(long taskId) {
        return db.queryForList(
            "SELECT b.record_id FROM receiving_record_box b JOIN receiving_record r ON r.id=b.record_id JOIN shipping_note_task_item i ON i.source_detail_id=b.order_detail_id WHERE i.task_id=? AND b.received=1 AND r.status<>'CANCELLED' UNION SELECT record_id FROM receiving_record_shipping_line WHERE shipping_note_task_id=? UNION SELECT record_id FROM receiving_record_shipping_note WHERE shipping_note_task_id=?",
            Long.class,
            taskId,
            taskId,
            taskId
        );
    }

    public Long recordForTask(long taskId) {
        var rows = db.queryForList(
            "SELECT record_id FROM receiving_record_shipping_line WHERE shipping_note_task_id=? UNION SELECT record_id FROM receiving_record_shipping_note WHERE shipping_note_task_id=?",
            Long.class,
            taskId,
            taskId
        );
        return rows.isEmpty() ? null : rows.get(0);
    }

    public void link(Long recordId, List<OrderRecordDetail> selected, long taskId) {
        for (var detail : selected)
            db.update(
                "INSERT INTO receiving_record_shipping_line(record_id,order_id,order_detail_id,shipping_note_task_id) VALUES(?,?,?,?)",
                recordId != null ? recordId : sources(detail.getId()).get(0).recordId(),
                detail.getOrderId(),
                detail.getId(),
                taskId
            );
        syncStatuses(selected.stream().map(OrderRecordDetail::getOrderId).distinct().toList());
    }

    public void unlink(long taskId) {
        var ids = db.queryForList(
            "SELECT order_id FROM receiving_record_shipping_line WHERE shipping_note_task_id=? UNION SELECT order_id FROM receiving_record_shipping_note WHERE shipping_note_task_id=?",
            Long.class,
            taskId,
            taskId
        );
        db.update(
            "DELETE FROM receiving_record_shipping_line WHERE shipping_note_task_id=?",
            taskId
        );
        db.update(
            "DELETE FROM receiving_record_shipping_note WHERE shipping_note_task_id=?",
            taskId
        );
        syncStatuses(ids);
    }

    public Map<Long, Integer> returnedItemCounts(List<Long> taskIds) {
        if (taskIds.isEmpty()) return Map.of();
        var counts = new HashMap<Long, Integer>();
        namedDb.query(
            "SELECT w.shipping_note_task_id,COUNT(DISTINCT b.order_detail_id) AS returned_count " +
            "FROM receiving_rework_box w JOIN receiving_record_box b ON b.id=w.box_id " +
            "WHERE w.shipping_note_task_id IN (:ids) GROUP BY w.shipping_note_task_id",
            Map.of("ids", taskIds), rs -> {
                counts.put(rs.getLong("shipping_note_task_id"), rs.getInt("returned_count"));
            });
        return counts;
    }

    public List<Rework> taskReworks(long taskId) {
        return reworks("w.shipping_note_task_id=?", taskId);
    }

    private List<Rework> recordReworks(long recordId) {
        return reworks("b.record_id=?", recordId);
    }

    private List<Rework> recordReworks(long recordId, Map<String, Object> head) {
        return ((Number) head.get("returned_count")).intValue() > 0 ? recordReworks(recordId) : List.of();
    }

    private List<Rework> reworks(String condition, long id) {
        var rows = db.queryForList(
            "SELECT b.order_id,b.order_no,b.order_detail_id,b.development_no,b.carton_no,b.actual_pairs," +
            "w.task_no,w.reason,w.returned_at FROM receiving_rework_box w JOIN receiving_record_box b ON b.id=w.box_id " +
            "WHERE " + condition + " ORDER BY w.returned_at DESC,b.id", id
        );
        // A receipt box belongs to only one return. A detail may span several receipt batches.
        return rows.stream().collect(Collectors.groupingBy(
            row -> ((Number) row.get("order_detail_id")).longValue(), LinkedHashMap::new, Collectors.toList()
        )).entrySet().stream().map(entry -> {
            var boxes = entry.getValue();
            var first = boxes.get(0);
            return new Rework(
                (String) first.get("task_no"), ((Number) first.get("order_id")).longValue(),
                (String) first.get("order_no"), entry.getKey(), (String) first.get("development_no"),
                boxes.stream().map(b -> (String) b.get("carton_no")).toList(),
                boxes.stream().mapToInt(b -> ((Number) b.get("actual_pairs")).intValue()).sum(),
                (String) first.get("reason"), time(first.get("returned_at"))
            );
        }).toList();
    }

    /** Caller locks the shipment and its orders, then removes just this shipping item in the same transaction. */
    public void releaseForRework(ShippingNoteTask task, OrderRecordDetail detail, String reason) {
        long orderId = detail.getOrderId(), detailId = detail.getId();
        if (detailHasShipping(detailId)) throw new BusinessException("该款还关联其他出货单，请先核对");
        if (db.queryForList(
            "SELECT record_id FROM receiving_record_shipping_line WHERE shipping_note_task_id=? AND order_id=? AND order_detail_id=? " +
            "UNION SELECT record_id FROM receiving_record_shipping_note WHERE shipping_note_task_id=? AND order_id=?",
            Long.class, task.getId(), orderId, detailId, task.getId(), orderId
        ).isEmpty()) throw new BusinessException("该款缺少原收货关联，请先核对");
        var model = expected(orderId);
        var stock = received(orderId);
        if (!lineReady(detail, model, stock)) throw new BusinessException("收货与装箱数据不一致，请先核对箱号和双数");
        var boxes = model.entrySet().stream()
            .filter(e -> e.getValue().detail().getId().equals(detailId))
            .map(e -> stock.get(e.getKey())).toList();
        var records = boxes.stream().map(Received::recordId).distinct().sorted().toList();
        for (long recordId : records) {
            db.queryForObject("SELECT id FROM receiving_record WHERE id=? FOR UPDATE", Long.class, recordId);
        }
        var params = Map.of("ids", boxes.stream().map(Received::id).toList(), "detail", detailId,
            "task", task.getId(), "no", task.getTaskNo(), "reason", clean(reason), "at", LocalDateTime.now());
        int saved = namedDb.update(
            "INSERT INTO receiving_rework_box(box_id,shipping_note_task_id,task_no,reason,returned_at) " +
            "SELECT id,:task,:no,:reason,:at FROM receiving_record_box " +
            "WHERE id IN (:ids) AND received=1 AND order_detail_id=:detail", params);
        if (saved != boxes.size()) throw new BusinessException("原收货款明细已变化，请先核对");
        namedDb.update("UPDATE receiving_record_box SET received=0 WHERE id IN (:ids)", params);
        db.update("DELETE FROM receiving_record_shipping_line WHERE shipping_note_task_id=? AND order_detail_id=?",
            task.getId(), detailId);
        // Split a legacy whole-order link so it no longer blocks re-shipping the returned detail.
        db.update(
            "INSERT INTO receiving_record_shipping_line(record_id,order_id,order_detail_id,shipping_note_task_id) " +
            "SELECT n.record_id,n.order_id,i.source_detail_id,i.task_id FROM receiving_record_shipping_note n " +
            "JOIN shipping_note_task_item i ON i.task_id=n.shipping_note_task_id AND i.order_id=n.order_id " +
            "WHERE n.shipping_note_task_id=? AND n.order_id=?", task.getId(), orderId);
        db.update("DELETE FROM receiving_record_shipping_note WHERE shipping_note_task_id=? AND order_id=?",
            task.getId(), orderId);
        for (long recordId : records) {
            db.update(
                "UPDATE receiving_record SET " +
                "order_count=(SELECT COUNT(DISTINCT order_id) FROM receiving_record_box WHERE record_id=? AND received=1)," +
                "received_box_count=(SELECT COUNT(*) FROM receiving_record_box WHERE record_id=? AND received=1)," +
                "received_pairs=(SELECT COALESCE(SUM(actual_pairs),0) FROM receiving_record_box WHERE record_id=? AND received=1)," +
                "short_box_count=(SELECT COUNT(*) FROM receiving_record_box WHERE record_id=? AND received=1 AND actual_pairs<expected_pairs) " +
                "WHERE id=?", recordId, recordId, recordId, recordId, recordId);
            db.update("UPDATE receiving_record SET status='CANCELLED' WHERE id=? AND received_box_count=0", recordId);
            syncStatus(recordId);
        }
    }

    private void syncStatuses(List<Long> orderIds) {
        var affected = new HashSet<Long>();
        for (long id : orderIds)
            affected.addAll(
                db.queryForList(
                    "SELECT DISTINCT record_id FROM receiving_record_box WHERE order_id=?",
                    Long.class,
                    id
                )
            );
        for (long id : new TreeSet<>(affected)) syncStatus(id);
    }

    private void syncStatus(long id) {
        var record = get(id);
        if (record.cancelled()) return;
        String state = switch (status(record)) {
            case "已完成" -> "CLOSED";
            case "部分开单" -> "PARTIALLY_SHIPPED";
            default -> "RECEIVED";
        };
        db.update("UPDATE receiving_record SET status=? WHERE id=?", state, id);
    }


    public void checkManualShipping(List<OrderRecordDetail> selected) {
        for (var detail : selected) {
            if (
                db.queryForObject(
                    "SELECT COUNT(*) FROM receiving_record_shipping_line WHERE order_detail_id=?",
                    Long.class,
                    detail.getId()
                ) > 0 ||
                db.queryForObject(
                    "SELECT COUNT(*) FROM receiving_record_shipping_note WHERE order_id=?",
                    Long.class,
                    detail.getOrderId()
                ) > 0
            ) throw new BusinessException("这个款已从收货记录开单，不能重复开单");
            if (db.queryForObject(
                "SELECT COUNT(*) FROM receiving_record_box b JOIN receiving_rework_box w ON w.box_id=b.id " +
                "WHERE b.order_detail_id=?", Long.class, detail.getId()
            ) > 0 && !lineReady(detail, expected(detail.getOrderId()), received(detail.getOrderId())))
                throw new BusinessException("该款已退回重做，请重新收齐后再开单");
        }
    }

    public Long taskForRequest(String requestId) {
        if (clean(requestId).isEmpty()) return null;
        var ids = db.queryForList(
            "SELECT id FROM shipping_note_task WHERE request_id=?",
            Long.class,
            requestId
        );
        return ids.isEmpty() ? null : ids.get(0);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResponse<MobileOrder> mobileOrders(String keyword, int page, int size) {
        return mobileOrders(keyword, page, size, false, null);
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public PageResponse<MobileOrder> mobileOrders(
        String keyword,
        int page,
        int size,
        boolean includeCartons,
        Long orderId
    ) {
        page = Math.max(1, page);
        size = Math.max(1, Math.min(100, size));
        long offset = (long) (page - 1) * size;
        var params = new HashMap<String, Object>();
        String where = " WHERE source_type=1";
        if (orderId != null) {
            where += " AND id=:orderId";
            params.put("orderId", orderId);
        }
        if (!clean(keyword).isEmpty()) {
            String q = clean(keyword).toLowerCase(Locale.ROOT);
            where +=
                " AND (LOWER(COALESCE(order_no,'')) LIKE :keyword ESCAPE '!' OR LOWER(COALESCE(customer_name,'')) LIKE :keyword ESCAPE '!' " +
                "OR EXISTS(SELECT 1 FROM order_record_detail search_detail WHERE search_detail.order_id=order_record.id AND LOWER(COALESCE(search_detail.development_no,'')) LIKE :keyword ESCAPE '!')";
            if (includeCartons) {
                var matching = cartonSearchOrders(q);
                if (!matching.isEmpty()) {
                    where += " OR id IN (:cartonOrders)";
                    params.put("cartonOrders", matching);
                }
            }
            where += ")";
            params.put(
                "keyword",
                "%" + q.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%"
            );
        }
        long total = namedDb.queryForObject(
            "SELECT COUNT(*) FROM order_record" + where,
            params,
            Long.class
        );
        var result = new PageResponse<MobileOrder>();
        result.setTotal(total);
        result.setPage(page);
        result.setSize(size);
        result.setRecords(List.of());
        if (offset >= total) return result;
        params.put("limit", size);
        params.put("offset", offset);
        var ids = namedDb.queryForList(
            "SELECT id FROM order_record" +
                where +
                " ORDER BY created_at DESC,id DESC LIMIT :limit OFFSET :offset",
            params,
            Long.class
        );
        if (ids.isEmpty()) return result;
        var pageOrders = orders
            .selectBatchIds(ids)
            .stream()
            .collect(Collectors.toMap(OrderRecord::getId, o -> o));
        var pageLines = details.selectList(
            new LambdaQueryWrapper<OrderRecordDetail>()
                .in(OrderRecordDetail::getOrderId, ids)
                .orderByAsc(OrderRecordDetail::getId)
        );
        var linesByOrder = pageLines
            .stream()
            .collect(Collectors.groupingBy(OrderRecordDetail::getOrderId));
        var packingByOrder = packing
            .selectList(
                new LambdaQueryWrapper<OrderPackingDetail>()
                    .in(OrderPackingDetail::getOrderId, ids)
                    .orderByAsc(OrderPackingDetail::getId)
            )
            .stream()
            .collect(Collectors.groupingBy(OrderPackingDetail::getOrderId));
        var receivedByOrder = namedDb
            .queryForList(
                "SELECT b.* FROM receiving_record_box b JOIN receiving_record r ON r.id=b.record_id " +
                    "WHERE b.order_id IN (:ids) AND b.received=1 AND r.status<>'CANCELLED' ORDER BY b.id",
                Map.of("ids", ids)
            )
            .stream()
            .collect(Collectors.groupingBy(row -> ((Number) row.get("order_id")).longValue()));
        var detailIds = pageLines.stream().map(OrderRecordDetail::getId).toList();
        Set<Long> shippedIds = detailIds.isEmpty()
            ? Set.of()
            : new HashSet<>(
                  namedDb.queryForList(
                      "SELECT DISTINCT source_detail_id FROM shipping_note_task_item WHERE source_detail_id IN (:ids)",
                      Map.of("ids", detailIds),
                      Long.class
                  )
              );
        var records = new ArrayList<MobileOrder>();
        for (long id : ids) {
            var order = pageOrders.get(id);
            var lines = linesByOrder.getOrDefault(id, List.of());
            Map<String, Expected> models;
            Map<String, Received> stock;
            String issue = null;
            try {
                models = expected(id, lines, packingByOrder.getOrDefault(id, List.of()));
                stock = mobileStock(receivedByOrder.getOrDefault(id, List.of()));
            } catch (BusinessException ex) {
                // Invalid business data affects this order; SQL failures still propagate.
                models = Map.of();
                stock = Map.of();
                issue = ex.getMessage();
            }
            records.add(mobileOrder(order, lines, models, stock, issue, shippedIds));
        }
        result.setRecords(records);
        return result;
    }

    private Set<Long> cartonSearchOrders(String keyword) {
        var result = new HashSet<Long>();
        var rows = db.queryForList(
            "SELECT p.order_id,p.carton_start,p.carton_end FROM order_packing_detail p JOIN order_record o ON o.id=p.order_id WHERE o.source_type=1"
        );
        for (var row : rows) {
            long orderId = ((Number) row.get("order_id")).longValue();
            if (result.contains(orderId)) continue;
            String first = clean((String) row.get("carton_start")),
                last = clean((String) row.get("carton_end"));
            var start = CARTON.matcher(first);
            var end = CARTON.matcher(last.isEmpty() ? first : last);
            if (
                !start.matches() ||
                !end.matches() ||
                !start.group(1).equalsIgnoreCase(end.group(1)) ||
                !start.group(3).equalsIgnoreCase(end.group(3))
            ) continue;
            try {
                long from = Long.parseLong(start.group(2)),
                    to = Long.parseLong(end.group(2));
                if (to < from || to - from >= 10000) continue;
                for (long n = from; ; n++) {
                    String digits = Long.toString(n);
                    String carton =
                        start.group(1) +
                        "0".repeat(Math.max(0, start.group(2).length() - digits.length())) +
                        digits +
                        start.group(3);
                    if (carton.toLowerCase(Locale.ROOT).contains(keyword)) {
                        result.add(orderId);
                        break;
                    }
                    if (n == to) break;
                }
            } catch (NumberFormatException ignored) {
                /* Invalid packing is reported when its order is rendered. */
            }
        }
        return result;
    }

    private Map<String, Received> mobileStock(List<Map<String, Object>> rows) {
        var result = new LinkedHashMap<String, Received>();
        for (var row : rows) {
            var packingId = (Number) row.get("packing_detail_id");
            var item = new Received(
                ((Number) row.get("id")).longValue(),
                ((Number) row.get("record_id")).longValue(),
                packingId == null ? 0 : packingId.longValue(),
                ((Number) row.get("expected_pairs")).intValue(),
                ((Number) row.get("actual_pairs")).intValue(),
                (String) row.get("short_reason"),
                Objects.requireNonNull(time(row.get("received_at")))
            );
            if (
                result.putIfAbsent(key((String) row.get("carton_no")), item) != null
            ) throw new BusinessException("同一箱存在重复收货数据，请先核对");
        }
        return result;
    }

    private MobileOrder mobileOrder(
        OrderRecord order,
        List<OrderRecordDetail> lines,
        Map<String, Expected> expected,
        Map<String, Received> received,
        String receivingError,
        Set<Long> shippedIds
    ) {
        return new MobileOrder(
            order.getId(),
            clean(order.getOrderNo()),
            clean(order.getCustomerName()),
            lines
                .stream()
                .map(OrderRecordDetail::getDeliveryDate)
                .filter(Objects::nonNull)
                .min(LocalDate::compareTo)
                .map(LocalDate::toString)
                .orElse(""),
            lines
                .stream()
                .map(detail ->
                    new MobileLine(
                        order.getId() + "-" + detail.getId(),
                        clean(detail.getDevelopmentNo()),
                        LedgerDataService.quantity(detail),
                        OrderRecordDetailResponse.from(detail, List.of()).getSizeQuantities(),
                        expected
                            .entrySet()
                            .stream()
                            .filter(e -> e.getValue().detail().getId().equals(detail.getId()))
                            .map(e -> {
                                var r = received.get(e.getKey());
                                boolean valid = matches(e.getValue(), r);
                                return new MobileBox(
                                    e.getValue().no(),
                                    e.getValue().pairs(),
                                    valid ? r.actual() : e.getValue().pairs(),
                                    valid ? clean(r.reason()) : "",
                                    valid ? r.at().toString() : null
                                );
                            })
                            .toList(),
                        shippedIds.contains(detail.getId())
                    )
                )
                .toList(),
            receivingError
        );
    }
}
