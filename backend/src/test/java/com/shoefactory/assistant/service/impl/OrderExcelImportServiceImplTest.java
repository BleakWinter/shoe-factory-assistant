package com.shoefactory.assistant.service.impl;

import com.shoefactory.assistant.common.BusinessException;
import com.shoefactory.assistant.config.FileStorageProperties;
import com.shoefactory.assistant.entity.OrderRecord;
import com.shoefactory.assistant.service.OrderImportResult;
import com.shoefactory.assistant.util.FileStorageUtil;
import com.shoefactory.assistant.util.StoredFile;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.usermodel.Sheet;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.function.Consumer;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OrderExcelImportServiceImplTest {

    @TempDir
    Path tempDir;

    @Test
    void readsOrderSheetWhenSheetNameHasTrailingSpace() throws Exception {
        Path workbookPath = tempDir.resolve("order.xlsx");
        try (XSSFWorkbook workbook = new XSSFWorkbook()) {
            populateOrderSheet(workbook.createSheet("订单 "));
            workbook.getCreationHelper().createFormulaEvaluator().evaluateAll();
            try (OutputStream outputStream = Files.newOutputStream(workbookPath)) {
                workbook.write(outputStream);
            }
        }

        OrderExcelImportServiceImpl service = new OrderExcelImportServiceImpl(fileStorageUtil());
        StoredFile storedFile = new StoredFile(
                "JCC-2607-JCD-172.xlsx",
                "xlsx",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                Files.size(workbookPath),
                workbookPath
        );

        OrderRecord summary = service.readOrderSummary(workbookPath, storedFile);
        assertEquals("JCC-2607", summary.getOrderNo());
        assertEquals(43, summary.getTotalQuantity());
        assertEquals(5, summary.getTotalCartonCount());

        OrderImportResult importResult = service.importOrderDetails(workbookPath, storedFile, "SFTEST");
        assertEquals(2, importResult.getDetails().size());
        assertEquals(43, importResult.getOrder().getTotalQuantity());
        assertEquals(5, importResult.getOrder().getTotalCartonCount());
    }

    @Test
    void readsCachedFormulaResultsForOrderCartonRangesAndIdentifiers() throws Exception {
        OrderImportResult result = importOrderWith(sheet -> {
            Row first = sheet.getRow(5);
            first.createCell(42).setCellValue(35087);
            first.createCell(43).setCellFormula("AQ6+AO6-1");
            first.getCell(10).setCellFormula("\"NMU\"&67376");
            first.createCell(12).setCellFormula("50285926+0");
            Row second = sheet.getRow(6);
            second.createCell(42).setCellFormula("AR6+1");
            second.createCell(43).setCellFormula("AQ7+AO7-1");
            second.getCell(10).setCellFormula("\"\"");
        });

        var first = result.getDetails().get(0);
        var second = result.getDetails().get(1);
        assertEquals("35087", first.getCartonStart());
        assertEquals("35089", first.getCartonEnd());
        assertEquals("35090", second.getCartonStart());
        assertEquals("35091", second.getCartonEnd());
        assertEquals("NMU67376", first.getCustomerOrderNo());
        assertEquals("50285926", first.getPoNo());
        assertNull(second.getCustomerOrderNo());
        assertEquals(43, result.getOrder().getTotalQuantity());
        assertEquals(5, result.getOrder().getTotalCartonCount());
    }

    @Test
    void inheritsDateNextToMergedHeaderLabelWhenDetailColumnIsAbsent() throws Exception {
        OrderImportResult result = importOrderWith(sheet -> {
            Row metadata = sheet.getRow(3);
            metadata.createCell(14).setCellValue("出 货 日 期：");
            metadata.createCell(16).setCellValue("12/21/2026");
            sheet.addMergedRegion(new CellRangeAddress(3, 3, 14, 15));
            sheet.addMergedRegion(new CellRangeAddress(3, 3, 16, 17));
            sheet.getRow(5).getCell(10).setCellValue("2026-12-31");
        });

        assertEquals(2, result.getDetails().size());
        assertEquals(LocalDate.of(2026, 12, 21), result.getDetails().get(0).getDeliveryDate());
        assertEquals(LocalDate.of(2026, 12, 21), result.getDetails().get(1).getDeliveryDate());
    }

    @Test
    void prefersDetailDateAndInheritsHeaderOnlyForBlankCells() throws Exception {
        OrderImportResult result = importOrderWith(sheet -> {
            sheet.getRow(3).createCell(13).setCellValue("出货日期");
            sheet.getRow(3).createCell(14).setCellValue("2026-12-21");
            sheet.getRow(4).createCell(11).setCellValue("出货日期");
            var dateCell = sheet.getRow(5).createCell(11);
            dateCell.setCellFormula("DATE(2026,12,7)");
            var dateStyle = sheet.getWorkbook().createCellStyle();
            dateStyle.setDataFormat(sheet.getWorkbook().createDataFormat().getFormat("m\"月\"d\"日\""));
            dateCell.setCellStyle(dateStyle);
            sheet.getRow(6).createCell(11).setCellFormula("\"\"");
            sheet.shiftRows(7, 7, 1);
            Row invalidDateRow = sheet.createRow(7);
            populateDetailRow(invalidDateRow, "JCD-172-57-04", 10, 1);
            invalidDateRow.createCell(11).setCellValue("2/30/2027");
        });

        assertEquals(3, result.getDetails().size());
        assertEquals(LocalDate.of(2026, 12, 7), result.getDetails().get(0).getDeliveryDate());
        assertEquals(LocalDate.of(2026, 12, 21), result.getDetails().get(1).getDeliveryDate());
        assertNull(result.getDetails().get(2).getDeliveryDate());
    }

    @Test
    void readsDetailDatesWhenHeaderSaysSeeBelow() throws Exception {
        OrderImportResult result = importOrderWith(sheet -> {
            sheet.getRow(3).createCell(14).setCellValue("出货时间：");
            sheet.getRow(3).createCell(15).setCellValue("如下");
            sheet.getRow(3).createCell(19).setCellValue("2026-12-31");
            sheet.getRow(4).createCell(11).setCellValue("交期");
            sheet.getRow(5).createCell(11).setCellValue(LocalDate.of(2026, 12, 7));
        });

        assertEquals(LocalDate.of(2026, 12, 7), result.getDetails().get(0).getDeliveryDate());
        assertNull(result.getDetails().get(1).getDeliveryDate());
    }

    @Test
    void leavesHeaderDateBeforeOrderDateForReview() throws Exception {
        OrderImportResult result = importOrderWith(sheet -> {
            Row orderDate = sheet.createRow(1);
            orderDate.createCell(13).setCellValue("订 单 日 期：");
            orderDate.createCell(14).setCellValue("11/6/2026");
            sheet.getRow(3).createCell(13).setCellValue("出货日期：");
            sheet.getRow(3).createCell(14).setCellValue("1/6/2026");
        });

        assertEquals(2, result.getDetails().size());
        assertTrue(result.getDetails().stream().allMatch(detail -> detail.getDeliveryDate() == null));
    }

    @Test
    void skipsEmptyPackingTemplateRows() throws Exception {
        Path workbookPath = tempDir.resolve("packing.xlsx");
        try (XSSFWorkbook workbook = new XSSFWorkbook()) {
            Sheet sheet = workbook.createSheet("装箱单");
            populatePackingHeader(sheet.createRow(0));
            sheet.createRow(1).createCell(2).setCellValue("模板中的空行");
            populatePackingDetailRow(sheet.createRow(2));
            try (OutputStream outputStream = Files.newOutputStream(workbookPath)) {
                workbook.write(outputStream);
            }
        }

        OrderExcelImportServiceImpl service = new OrderExcelImportServiceImpl(fileStorageUtil());
        var details = service.importPackingDetails(workbookPath, packingOrder(), "SFTEST");

        assertEquals(1, details.size());
        assertEquals("JCD-401-1-01", details.get(0).getCompanyStyleNo());
    }

    @Test
    void readsCachedFormulaResultsForPackingCartonRangesAndFormattedIdentifiers() throws Exception {
        Path workbookPath = tempDir.resolve("packing-formulas.xlsx");
        try (XSSFWorkbook workbook = new XSSFWorkbook()) {
            Sheet sheet = workbook.createSheet("装箱单 已更新");
            populatePackingHeader(sheet.createRow(0));
            Row first = sheet.createRow(1);
            populatePackingDetailRow(first);
            first.getCell(1).setCellFormula("\"JCD-401-1-01\"");
            first.getCell(3).setCellFormula("7+0");
            var identifierStyle = workbook.createCellStyle();
            identifierStyle.setDataFormat(workbook.createDataFormat().getFormat("000000"));
            first.getCell(3).setCellStyle(identifierStyle);
            first.getCell(9).setCellFormula("35087+0");
            first.getCell(10).setCellFormula("J2+H2-1");
            Row second = sheet.createRow(2);
            populatePackingDetailRow(second);
            second.getCell(9).setCellFormula("K2+1");
            second.getCell(10).setCellFormula("J3+H3-1");
            workbook.getCreationHelper().createFormulaEvaluator().evaluateAll();
            try (OutputStream outputStream = Files.newOutputStream(workbookPath)) {
                workbook.write(outputStream);
            }
        }

        var details = new OrderExcelImportServiceImpl(fileStorageUtil())
                .importPackingDetails(workbookPath, packingOrder(), "SFTEST");

        assertEquals(2, details.size());
        assertEquals("JCD-401-1-01", details.get(0).getCompanyStyleNo());
        assertEquals("000007", details.get(0).getCustomerOrderNo());
        assertEquals("35087", details.get(0).getCartonStart());
        assertEquals("35087", details.get(0).getCartonEnd());
        assertEquals("35088", details.get(1).getCartonStart());
        assertEquals("35088", details.get(1).getCartonEnd());
        assertEquals(20, details.stream().mapToInt(detail -> detail.getTotalPairs()).sum());
    }

    @Test
    void readsPackingContinuationRowsBeforeTotal() throws Exception {
        Path workbookPath = tempDir.resolve("packing-continuation.xlsx");
        try (XSSFWorkbook workbook = new XSSFWorkbook()) {
            Sheet sheet = workbook.createSheet("装箱单");
            populatePackingHeader(sheet.createRow(0));
            populatePackingDetailRow(sheet.createRow(1));
            Row continuation = sheet.createRow(2);
            continuation.createCell(5).setCellValue(12);
            continuation.createCell(6).setCellFormula("F3");
            continuation.createCell(7).setCellValue(2);
            continuation.createCell(8).setCellFormula("G3*H3");
            continuation.createCell(9).setCellValue("101");
            continuation.createCell(10).setCellValue("102");

            Row nextStyle = sheet.createRow(3);
            populatePackingDetailRow(nextStyle);
            nextStyle.getCell(1).setCellValue("JCD-401-1-02");
            nextStyle.getCell(9).setCellValue("103");
            nextStyle.getCell(10).setCellValue("103");

            Row total = sheet.createRow(4);
            total.createCell(7).setCellFormula("SUM(H2:H4)");
            total.createCell(8).setCellFormula("SUM(I2:I4)");
            workbook.getCreationHelper().createFormulaEvaluator().evaluateAll();
            try (OutputStream outputStream = Files.newOutputStream(workbookPath)) {
                workbook.write(outputStream);
            }
        }

        OrderExcelImportServiceImpl service = new OrderExcelImportServiceImpl(fileStorageUtil());
        var details = service.importPackingDetails(workbookPath, packingOrder(), "SFTEST");

        assertEquals(3, details.size());
        assertEquals("JCD-401-1-01", details.get(1).getCompanyStyleNo());
        assertEquals("TEST", details.get(1).getCustomerName());
        assertEquals("101", details.get(1).getCartonStart());
        assertEquals(24, details.get(1).getTotalPairs());
        assertEquals("JCD-401-1-02", details.get(2).getCompanyStyleNo());
        assertEquals(4, details.stream().mapToInt(detail -> detail.getCartonCount()).sum());
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    void continuesPastResidualRowsWithoutStyleOrCartonNumbers(boolean hidden) throws Exception {
        Path workbookPath = tempDir.resolve("packing-residual.xlsx");
        try (XSSFWorkbook workbook = new XSSFWorkbook()) {
            Sheet sheet = workbook.createSheet("装箱单 ");
            populatePackingHeader(sheet.createRow(0));
            populatePackingDetailRow(sheet.createRow(1));
            for (int i = 2; i < 7; i++) {
                Row residual = sheet.createRow(i);
                residual.setZeroHeight(hidden);
                residual.createCell(3).setCellValue("NMU68560");
                residual.createCell(5).setCellValue(i == 6 ? 9 : 10);
                residual.createCell(7).setCellValue(1);
                residual.createCell(8).setCellValue(i == 6 ? 9 : 10);
            }
            // 没有尺码但仍有客人单号的中间残留也不是合计行。
            Row residual = sheet.createRow(7);
            residual.createCell(3).setCellValue("NMU68560");
            residual.createCell(8).setCellValue(10);
            Row last = sheet.createRow(8);
            populatePackingDetailRow(last);
            last.setZeroHeight(true); // 隐藏的有效装箱行仍须识别。
            last.getCell(1).setCellValue("JCD-245-9-02");
            last.getCell(5).setCellValue(9);
            last.getCell(7).setCellValue(8);
            last.getCell(8).setCellValue(72);
            last.getCell(9).setCellValue("101");
            last.getCell(10).setCellValue("108");
            Row total = sheet.createRow(9);
            total.createCell(7).setCellValue(9);
            total.createCell(8).setCellValue(82);
            // 真正合计之后的内容不作为这张单的明细。
            populatePackingDetailRow(sheet.createRow(10));
            try (OutputStream outputStream = Files.newOutputStream(workbookPath)) {
                workbook.write(outputStream);
            }
        }

        var details = new OrderExcelImportServiceImpl(fileStorageUtil())
                .importPackingDetails(workbookPath, packingOrder(), "SFTEST");

        assertEquals(2, details.size());
        assertEquals("JCD-245-9-02", details.get(1).getCompanyStyleNo());
        assertEquals(9, details.get(1).getRowIndex());
        assertEquals(82, details.stream().mapToInt(detail -> detail.getTotalPairs()).sum());
        assertEquals(9, details.stream().mapToInt(detail -> detail.getCartonCount()).sum());
    }

    @Test
    void rejectsPackingSheetWithoutActualData() throws Exception {
        Path workbookPath = tempDir.resolve("empty-packing.xlsx");
        try (XSSFWorkbook workbook = new XSSFWorkbook()) {
            Sheet sheet = workbook.createSheet("装箱单");
            populatePackingHeader(sheet.createRow(0));
            sheet.createRow(1).createCell(2).setCellValue("模板中的空行");
            try (OutputStream outputStream = Files.newOutputStream(workbookPath)) {
                workbook.write(outputStream);
            }
        }

        OrderExcelImportServiceImpl service = new OrderExcelImportServiceImpl(fileStorageUtil());
        BusinessException error = assertThrows(
                BusinessException.class,
                () -> service.importPackingDetails(workbookPath, packingOrder(), "SFTEST")
        );

        assertTrue(error.getMessage().contains("未解析到明细行"));
    }

    private OrderImportResult importOrderWith(Consumer<Sheet> customize) throws Exception {
        Path workbookPath = tempDir.resolve("order-dates.xlsx");
        try (XSSFWorkbook workbook = new XSSFWorkbook()) {
            Sheet sheet = workbook.createSheet("订单");
            populateOrderSheet(sheet);
            customize.accept(sheet);
            workbook.getCreationHelper().createFormulaEvaluator().evaluateAll();
            try (OutputStream outputStream = Files.newOutputStream(workbookPath)) {
                workbook.write(outputStream);
            }
        }
        StoredFile storedFile = new StoredFile("JCC-2607.xlsx", "xlsx",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", Files.size(workbookPath), workbookPath);
        return new OrderExcelImportServiceImpl(fileStorageUtil()).importOrderDetails(workbookPath, storedFile, "SFTEST");
    }

    private FileStorageUtil fileStorageUtil() {
        FileStorageProperties properties = new FileStorageProperties();
        properties.setRootPath(tempDir.resolve("storage").toString());
        return new FileStorageUtil(properties);
    }

    private void populateOrderSheet(Sheet sheet) {
        Row metadata = sheet.createRow(3);
        metadata.createCell(6).setCellValue("发票编号：");
        metadata.createCell(7).setCellValue("JCC-2607");

        Row header = sheet.createRow(4);
        header.createCell(6).setCellValue("图片");
        header.createCell(7).setCellValue("楦头");
        header.createCell(8).setCellValue("开发编号");
        header.createCell(9).setCellValue("客人");
        header.createCell(10).setCellValue("客人订单号");
        header.createCell(12).setCellValue("PO号码");
        header.createCell(22).setCellValue("商标");
        header.createCell(24).setCellValue("5");
        header.createCell(25).setCellValue("5.5");
        header.createCell(39).setCellValue("双数");
        header.createCell(40).setCellValue("箱数");
        header.createCell(41).setCellValue("总数量");
        header.createCell(42).setCellValue("开始箱号");
        header.createCell(43).setCellValue("结束箱号");

        populateDetailRow(sheet.createRow(5), "JCD-172-57-03", 26, 3);
        populateDetailRow(sheet.createRow(6), "JCD-172-57-02", 17, 2);

        Row total = sheet.createRow(7);
        total.createCell(6).setCellValue("合计");
        total.createCell(40).setCellFormula("SUM(AO6:AO7)");
        total.createCell(41).setCellFormula("SUM(AP6:AP7)");
    }

    private void populateDetailRow(Row row, String developmentNo, int quantity, int cartons) {
        row.createCell(7).setCellValue("JCD-172");
        row.createCell(8).setCellValue(developmentNo);
        row.createCell(9).setCellValue("JCC");
        row.createCell(10).setCellValue("DV2026007");
        row.createCell(22).setCellValue("Jeffrey Campbell");
        row.createCell(24).setCellValue(quantity);
        int rowNumber = row.getRowNum() + 1;
        row.createCell(39).setCellFormula("Y" + rowNumber);
        row.createCell(40).setCellFormula(cartons + "+0");
        row.createCell(41).setCellFormula("AN" + rowNumber);
    }

    private OrderRecord packingOrder() {
        OrderRecord order = new OrderRecord();
        order.setOrderNo("ORDER-401");
        order.setCustomerName("TEST");
        return order;
    }

    private void populatePackingHeader(Row header) {
        header.createCell(0).setCellValue("图片");
        header.createCell(1).setCellValue("公司款号");
        header.createCell(2).setCellValue("客人");
        header.createCell(3).setCellValue("客人订单号");
        header.createCell(4).setCellValue("商标");
        header.createCell(5).setCellValue("6");
        header.createCell(6).setCellValue("PRS");
        header.createCell(7).setCellValue("CTNS");
        header.createCell(8).setCellValue("TTL PRS");
        header.createCell(9).setCellValue("CTN START");
        header.createCell(10).setCellValue("CTN END");
    }

    private void populatePackingDetailRow(Row row) {
        row.createCell(1).setCellValue("JCD-401-1-01");
        row.createCell(2).setCellValue("TEST");
        row.createCell(3).setCellValue("ORDER-401");
        row.createCell(4).setCellValue("TEST");
        row.createCell(5).setCellValue(10);
        row.createCell(6).setCellValue(10);
        row.createCell(7).setCellValue(1);
        row.createCell(8).setCellValue(10);
        row.createCell(9).setCellValue("100");
        row.createCell(10).setCellValue("100");
    }
}
