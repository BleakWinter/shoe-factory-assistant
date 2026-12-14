// Run against ReceivingIntegrationServer with a fresh receiving-test database.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const mobileUrl = process.env.MOBILE_URL || "http://127.0.0.1:15174";
const webUrl = process.env.WEB_URL || "http://127.0.0.1:15173";
const output = process.env.E2E_OUTPUT || join(tmpdir(), "shoe-receiving-e2e");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
});
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
const pc = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
for (const page of [mobile, pc]) page.on("pageerror", (error) => errors.push(error.message));
const api = async (path) => {
  const response = await pc.request.get(`${webUrl}/api${path}`);
  const body = await response.json();
  assert.equal(body.success, true, body.message);
  return body.data;
};
const hasText = async (page, text) => {
  await page.getByText(text, { exact: true }).filter({ visible: true }).first().waitFor();
};
async function receiveBox(orderNo, carton, actual) {
  await mobile.getByPlaceholder("输入箱号或订单号").fill(orderNo);
  await mobile
    .locator(".boxgrid button")
    .filter({ hasText: new RegExp(`^${carton}`) })
    .click();
  const dialog = mobile.getByRole("dialog");
  if (actual !== undefined) {
    await dialog.getByRole("spinbutton", { name: "实收双数" }).fill(String(actual));
    await dialog.getByRole("button", { name: "缺码", exact: true }).click();
  }
  await dialog.getByRole("button", { name: "确认已收", exact: true }).click();
}
async function finishReceipt() {
  const response = mobile.waitForResponse(
    (r) => r.url().endsWith("/api/receiving-records") && r.request().method() === "POST",
  );
  await mobile.getByRole("button", { name: "结束收货", exact: true }).click();
  const body = await (await response).json();
  assert.equal(body.success, true, body.message);
  await hasText(mobile, "已生成收货记录");
  return body.data;
}
async function shipOneLine(recordId, developmentNo) {
  await pc.goto(`${webUrl}/receiving-records/${recordId}`);
  const row = pc.locator(".ant-table-row").filter({ hasText: developmentNo });
  await row.getByText("已齐套", { exact: true }).waitFor();
  await row.getByRole("checkbox").check();
  await pc.locator(".receiving-action-bar").getByRole("button", { name: /开出货单/ }).click();
  const editor = pc.locator(".ant-modal-content").filter({ hasText: "从收货记录开出货单" });
  await editor.waitFor();
  assert.equal(await editor.locator(".print-transfer-panel:visible .ant-table-row").count(), 1);
  assert.equal(await editor.getByRole("checkbox").count(), 0);
  const response = pc.waitForResponse(r => r.url().endsWith("/api/shipping-note-tasks") && r.request().method() === "POST");
  await editor.getByRole("button", { name: "保存任务", exact: true }).click();
  const result = await (await response).json();
  assert.equal(result.success, true, result.message);
  assert.equal(result.data.items.length, 1);
  await pc.waitForURL(`**/receiving-records/${recordId}`);
  return result.data;
}
try {
  let ready = false;
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const response = await pc.request.get(`${webUrl}/api/receiving-records`, { timeout: 1000 });
      if (response.ok() && (await response.json()).success) { ready = true; break; }
    } catch { /* The isolated backend may still be starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.equal(ready, true, "isolated backend must be ready");
  await mobile.goto(mobileUrl);
  await hasText(mobile, "26251");
  const invalidCard = mobile.locator(".card").filter({ hasText: "INVALID-PACKING" });
  await invalidCard.getByText("待修正", { exact: true }).waitFor();
  assert.match(await invalidCard.innerText(), /34600.*C300/);
  await invalidCard.click();
  assert.equal(
    await mobile.getByRole("button", { name: "请先在 PC 修正装箱单" }).isDisabled(),
    true,
  );
  await mobile.getByRole("button", { name: "订单", exact: true }).click();
  await mobile.getByRole("button", { name: "收货", exact: true }).click();
  await mobile.getByPlaceholder("输入箱号或订单号").fill("INVALID-PACKING");
  await mobile.getByText("暂不能收货", { exact: true }).waitFor();
  assert.equal(await mobile.locator(".boxgrid button").count(), 0);
  await mobile.getByRole("button", { name: "订单", exact: true }).click();
  console.log("PASS invalid order stays visible, isolated, and cannot be received");
  assert.equal(
    (await api("/receiving-records")).total,
    0,
    "start with an isolated, fresh test database",
  );
  await mobile.getByRole("button", { name: "收货", exact: true }).click();
  await receiveBox("26251", "001");
  await receiveBox("26251", "002", 7);
  await receiveBox("26240", "001");
  await mobile.evaluate(() => {
    const key = "shoe-factory-receiving-draft-v1";
    const draft = JSON.parse(localStorage.getItem(key));
    delete draft.boxes.find((box) => box.orderId === 3).details;
    localStorage.setItem(key, JSON.stringify(draft));
  });
  await mobile.reload();
  await hasText(mobile, "26251");
  await mobile
    .getByRole("button", { name: /收货/ })
    .filter({ has: mobile.locator(".badge") })
    .click();
  await mobile.locator(".sessionbar").waitFor();
  assert.match(await mobile.locator(".sessionbar").innerText(), /本次已收 3 箱/);
  assert.match(await mobile.locator(".sessionbar").innerText(), /27 双 · 2 单/);
  await mobile.getByRole("button", { name: "查看明细", exact: true }).click();
  await hasText(mobile, "本次收货明细");
  const draftOrder = mobile.getByRole("region", { name: "26251" });
  const shortBox = draftOrder.locator(".record-box-row").filter({ hasText: "箱 002" });
  assert.match(await shortBox.innerText(), /A102[\s\S]*7\/10 双[\s\S]*缺码/);
  const legacyOrder = mobile.getByRole("region", { name: "26240" });
  await legacyOrder.getByText("B205", { exact: true }).waitFor();
  assert.match(await legacyOrder.innerText(), /1 箱 · 10 双[\s\S]*箱 001[\s\S]*10\/10 双/);
  const first = await finishReceipt();
  assert.equal(first.receivedBoxCount, 3);
  assert.equal(first.receivedPairs, 27);
  assert.equal(first.shortBoxCount, 1);
  await mobile.getByRole("group", { name: "款明细开单状态" })
    .getByRole("button", { name: "未开单 2 条", exact: true }).waitFor();
  assert.equal(
    await mobile.evaluate(() => localStorage.getItem("shoe-factory-receiving-draft-v1")),
    null,
  );
  await mobile.screenshot({ path: `${output}/mobile-receipt.png`, fullPage: true });
  await mobile.reload();
  await hasText(mobile, "26251");
  await mobile.getByRole("button", { name: "收货", exact: true }).click();
  assert.equal(
    await mobile.locator(".sessionbar").count(),
    0,
    "refresh must not revive a submitted session",
  );
  assert.equal((await api("/receiving-records")).total, 1);
  await receiveBox("26251", "003");
  const second = await finishReceipt();
  assert.equal(second.receivedBoxCount, 1);
  console.log("PASS mobile receipt, pending draft recovery, refresh safety and split receipts");

  await pc.goto(`${webUrl}/receiving-records/${first.id}`);
  const row = pc.locator(".ant-table-row").filter({ hasText: "A102" });
  await row.waitFor();
  assert.equal(await row.getByRole("checkbox").isDisabled(), true);
  assert.match(await row.innerText(), /未满/);
  await row.locator(".ant-table-row-expand-icon").click();
  await pc
    .locator(".receiving-box-row")
    .filter({ hasText: "箱 002" })
    .getByRole("button", { name: "标记补满" })
    .click();
  const fill = pc.waitForResponse(
    (r) => r.url().endsWith("/boxes/fill") && r.request().method() === "PUT",
  );
  await pc
    .locator(".ant-modal-confirm")
    .getByRole("button", { name: "标记补满", exact: true })
    .click();
  assert.equal((await (await fill).json()).success, true);
  await row.getByText("已齐套", { exact: true }).waitFor();
  await row.getByRole("checkbox").check();
  assert.equal(await pc.locator(".ant-table-row").filter({ hasText: "A103" }).count(), 0);
  await pc
    .locator(".receiving-action-bar")
    .getByRole("button", { name: /开出货单/ })
    .click();
  const editor = pc.locator(".ant-modal-content").filter({ hasText: "从收货记录开出货单" });
  await editor.waitFor();
  assert.equal(await editor.locator(".print-transfer-panel:visible .ant-table-row").count(), 1);
  assert.equal(await editor.getByRole("checkbox").count(), 0);
  assert.equal(
    await editor.getByText("A104", { exact: true }).count(),
    0,
    "same-number part 2 must not enter the shipment",
  );
  await pc.screenshot({ path: `${output}/pc-shipping-draft.png`, fullPage: true });
  const save = pc.waitForResponse(
    (r) => r.url().endsWith("/api/shipping-note-tasks") && r.request().method() === "POST",
  );
  await editor.getByRole("button", { name: "保存任务", exact: true }).click();
  const saved = await (await save).json();
  assert.equal(saved.success, true, saved.message);
  await pc.waitForURL(`**/receiving-records/${first.id}`);
  await hasText(pc, "部分开单");
  assert.deepEqual((await api(`/receiving-records/${first.id}`)).shippedOrderIds, []);
  assert.deepEqual((await api(`/receiving-records/${second.id}`)).shippedOrderIds, []);
  await pc.screenshot({ path: `${output}/pc-partially-shipped.png`, fullPage: true });
  await mobile.reload();
  await hasText(mobile, "26251");
  await mobile.getByRole("button", { name: "记录", exact: true }).click();
  await mobile.locator(".record-summary").first().waitFor();
  await hasText(mobile, "部分开单");
  assert.equal(
    await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
    "390px mobile must not overflow",
  );
  console.log(
    "PASS PC fill, selected-line editor, part isolation and mobile/PC shared shipping status",
  );
  await mobile.locator(".card.tap").filter({ hasText: first.recordNo }).click();
  assert.equal(await mobile.getByRole("button", { name: "取消收货", exact: true }).isDisabled(), true);
  await mobile.getByRole("button", { name: "记录", exact: true }).click();
  await pc.goto(`${webUrl}/receiving-records/${first.id}`);
  assert.equal(await pc.getByRole("button", { name: "取消收货", exact: true }).isDisabled(), true);


  await pc.goto(`${webUrl}/tasks/shipping-note`);
  const task = pc.locator(".ant-table-row").filter({ hasText: "26251" });
  await task.getByRole("button", { name: /编\s*辑/ }).click();
  const edit = pc.locator(".ant-modal-content").filter({ hasText: "编辑出货单：" });
  await edit.waitFor();
  assert.equal(await edit.locator(".print-transfer-actions:visible").count(), 0);
  await edit.getByRole("button", { name: /取\s*消/ }).click();
  await task.getByRole("button", { name: /删\s*除/ }).click();
  const deletion = pc.waitForResponse(
    (r) =>
      r.url().endsWith(`/api/shipping-note-tasks/${saved.data.id}`) &&
      r.request().method() === "DELETE",
  );
  await pc
    .locator(".ant-modal-confirm")
    .getByRole("button", { name: "确认删除", exact: true })
    .click();
  assert.equal((await (await deletion).json()).success, true);
  assert.deepEqual((await api(`/receiving-records/${first.id}`)).shippedOrderIds, []);
  await pc.goto(`${webUrl}/receiving-records/${first.id}`);
  await pc
    .locator(".ant-table-row")
    .filter({ hasText: "A102" })
    .getByText("已齐套", { exact: true })
    .waitFor();
  console.log("PASS delete shipment restores orders to ready state");

  await pc.getByRole("button", { name: /手工开出货单/ }).click();
  await pc.getByRole("button", { name: /新建出货单/ }).click();
  const manual = pc.locator(".ant-modal-content").filter({ hasText: "新建出货单" });
  await manual.waitFor();
  assert.equal(await manual.locator(".print-transfer-actions:visible").count(), 1);
  await manual.getByRole("button", { name: /取\s*消/ }).click();
  await mobile.getByRole("button", { name: "收货", exact: true }).click();
  await receiveBox("26251", "004");
  await mobile.getByRole("button", { name: "更多", exact: true }).click();
  mobile.once("dialog", (dialog) => dialog.accept());
  await mobile.getByRole("button", { name: "放弃草稿", exact: true }).click();
  await mobile.getByRole("button", { name: "收货", exact: true }).click();
  assert.equal(await mobile.locator(".sessionbar").count(), 0);
  assert.equal((await api("/receiving-records")).total, 2);
  assert.deepEqual(errors, []);
  console.log("PASS original manual editor remains available; no browser runtime errors");

  await mobile.getByRole("button", { name: "记录", exact: true }).click();
  await mobile.locator(".card.tap").filter({ hasText: first.recordNo }).click();
  mobile.once("dialog", dialog => dialog.dismiss());
  await mobile.getByRole("button", { name: "取消收货", exact: true }).click();
  assert.equal((await api(`/receiving-records/${first.id}`)).cancelled, false);
  const cancelFirst = mobile.waitForResponse(r => r.url().endsWith(`/receiving-records/${first.id}/cancel`));
  mobile.once("dialog", dialog => dialog.accept());
  await mobile.getByRole("button", { name: "取消收货", exact: true }).click();
  assert.equal((await (await cancelFirst).json()).data.cancelled, true);
  await hasText(mobile, "这张收货记录已取消。以下保留取消前的内容，不再计入当前收货数量。");
  assert.equal(await mobile.getByRole("button", { name: "取消收货", exact: true }).count(), 0);
  const stock = (await api("/workshop/orders")).records.find(o => o.id === 1);
  assert.deepEqual(stock.lines.flatMap(l => l.boxes).filter(b => b.receivedAt).map(b => b.no), ["003"]);
  await pc.goto(`${webUrl}/receiving-records/${first.id}`);
  await pc.getByText("已取消", { exact: true }).first().waitFor();
  assert.equal(await pc.getByRole("button", { name: "标记补满", exact: true }).count(), 0);
  assert.equal(await pc.locator(".receiving-action-bar").getByRole("button", { name: /开出货单/ }).isDisabled(), true);
  await pc.goto(`${webUrl}/receiving-records/${second.id}`);
  await pc.getByRole("button", { name: "取消收货", exact: true }).click();
  const cancelSecond = pc.waitForResponse(r => r.url().endsWith(`/receiving-records/${second.id}/cancel`));
  await pc.locator(".ant-modal-confirm").getByRole("button", { name: "取消收货", exact: true }).click();
  assert.equal((await (await cancelSecond).json()).data.cancelled, true);
  await pc.getByText("已取消", { exact: true }).first().waitFor();
  await mobile.getByRole("button", { name: "记录", exact: true }).click();
  await mobile.getByRole("button", { name: "收货", exact: true }).click();
  await receiveBox("26251", "001");
  const replacement = await finishReceipt();
  assert.equal(replacement.receivedBoxCount, 1);
  assert.equal((await api(`/receiving-records/${first.id}`)).cancelled, true);
  await mobile.screenshot({ path: `${output}/mobile-cancel-and-receive.png`, fullPage: true });
  await pc.screenshot({ path: `${output}/pc-cancelled.png`, fullPage: true });
  assert.deepEqual(errors, []);
  console.log("PASS mobile/PC cancellation, confirmation dismissal, split-batch stock isolation, shipment guards, cancelled history and receiving again");

  await mobile.getByRole("button", { name: "完成", exact: true }).click();
  await receiveBox("26251", "002");
  const lineBatch = await finishReceipt();
  await pc.goto(`${webUrl}/receiving-records/${lineBatch.id}`);
  await pc.locator(".ant-table-row").filter({ hasText: "A102" }).getByText("已齐套", { exact: true }).waitFor();
  assert.equal(await pc.locator(".ant-table-row").filter({ hasText: "A103" }).count(), 0);
  await pc.screenshot({ path: `${output}/pc-one-line-ready.png`, fullPage: true });
  const lineTaskA = await shipOneLine(lineBatch.id, "A102");
  assert.deepEqual((await api(`/receiving-records/${lineBatch.id}`)).shippedDetailIds, [11]);
  assert.deepEqual((await api(`/receiving-records/${lineBatch.id}`)).shippedOrderIds, []);
  await mobile.getByRole("button", { name: "完成", exact: true }).click();
  await receiveBox("26251", "003", 7);
  const laterBatch = await finishReceipt();
  await pc.goto(`${webUrl}/receiving-records/${laterBatch.id}`);
  const laterLine = pc.locator(".ant-table-row").filter({ hasText: "A103" });
  await laterLine.getByText("未满", { exact: true }).waitFor();
  assert.equal(await pc.locator(".ant-table-row").filter({ hasText: "A102" }).count(), 0);
  assert.equal(await pc.getByRole("button", { name: "取消收货", exact: true }).isEnabled(), true);
  await laterLine.locator(".ant-table-row-expand-icon").click();
  await pc.getByRole("button", { name: "标记补满", exact: true }).click();
  const fillLater = pc.waitForResponse(r => r.url().endsWith("/boxes/fill") && r.request().method() === "PUT");
  await pc.locator(".ant-modal-confirm").getByRole("button", { name: "标记补满", exact: true }).click();
  assert.equal((await (await fillLater).json()).success, true);
  await shipOneLine(laterBatch.id, "A103");
  assert.deepEqual((await api(`/receiving-records/${laterBatch.id}`)).shippedDetailIds.sort(), [11, 12]);
  const deleteLine = await pc.request.delete(`${webUrl}/api/shipping-note-tasks/${lineTaskA.id}`);
  assert.equal((await deleteLine.json()).success, true);
  await pc.goto(`${webUrl}/receiving-records/${lineBatch.id}`);
  await pc.locator(".ant-table-row").filter({ hasText: "A102" }).getByText("已齐套", { exact: true }).waitFor();
  assert.equal(await pc.getByRole("button", { name: "取消收货", exact: true }).isEnabled(), true);
  await pc.getByRole("button", { name: "取消收货", exact: true }).click();
  const cancelUnshipped = pc.waitForResponse(r => r.url().endsWith(`/receiving-records/${lineBatch.id}/cancel`));
  await pc.locator(".ant-modal-confirm").getByRole("button", { name: "取消收货", exact: true }).click();
  assert.equal((await (await cancelUnshipped).json()).data.cancelled, true);
  assert.deepEqual((await api(`/receiving-records/${laterBatch.id}`)).shippedDetailIds, [12]);
  await mobile.reload();
  await hasText(mobile, "26251");
  await hasText(mobile, "部分开单");
  assert.deepEqual(errors, []);
  console.log("PASS one full style ships while other styles are missing; later style receipt/fill/shipment, line-only preview, deletion and independent cancellation");

  const taskCountBeforeLedger=(await api("/shipping-note-tasks")).total;
  await mobile.getByRole("button",{name:"收货",exact:true}).click();
  await receiveBox("26251","002");
  await receiveBox("26240","001");
  const ledgerBatch=await finishReceipt();
  assert.equal((await api("/shipping-note-tasks")).total,taskCountBeforeLedger,"receiving must never automatically create a shipment");
  await pc.goto(`${webUrl}/receiving-records`);
  await pc.getByRole("heading",{name:"收货明细",exact:true}).waitFor();
  const ledgerRows=pc.locator(".receiving-ledger-table .ant-table-row");
  await ledgerRows.filter({hasText:"A102"}).waitFor();
  assert.equal(await ledgerRows.count(),2);
  assert.equal(await ledgerRows.filter({hasText:"A103"}).count(),0,"billed style is hidden by the default unbilled filter");
  const ledgerA=ledgerRows.filter({hasText:"A102"});
  await ledgerA.getByText(replacement.recordNo,{exact:true}).waitFor();
  await ledgerA.getByText(ledgerBatch.recordNo,{exact:true}).waitFor();
  const keyword=pc.getByPlaceholder("输入收货编号、订单号、款号或客户");
  await keyword.fill(replacement.recordNo);
  await pc.getByRole("button",{name:/查\s*询/}).click();
  await ledgerRows.filter({hasText:"B205"}).waitFor({state:"hidden"});
  assert.equal(await ledgerRows.count(),1);
  await keyword.fill("");await pc.getByRole("button",{name:/查\s*询/}).click();
  await ledgerRows.filter({hasText:"B205"}).waitFor();
  await pc.screenshot({path:`${output}/pc-ledger-unbilled.png`,fullPage:true});
  await ledgerRows.filter({hasText:"A102"}).getByRole("checkbox").check();
  await ledgerRows.filter({hasText:"B205"}).getByRole("checkbox").check();
  await pc.locator(".receiving-action-bar").getByRole("button",{name:/开出货单/}).click();
  const ledgerEditor=pc.locator(".ant-modal-content").filter({hasText:"从收货明细开出货单"});
  await ledgerEditor.waitFor();
  assert.equal(await ledgerEditor.locator(".print-transfer-panel:visible .ant-table-row").count(),2);
  const ledgerSave=pc.waitForResponse(r=>r.url().endsWith("/api/shipping-note-tasks")&&r.request().method()==="POST");
  await ledgerEditor.getByRole("button",{name:"保存任务",exact:true}).click();
  const ledgerResponse=await ledgerSave,ledgerResult=await ledgerResponse.json();
  assert.equal(ledgerResult.success,true,ledgerResult.message);
  const ledgerPayload=ledgerResponse.request().postDataJSON();
  assert.equal(ledgerPayload.receivingRecordId,undefined);
  assert.deepEqual(ledgerPayload.receivingRecordIds.sort((a,b)=>a-b),[replacement.id,ledgerBatch.id].sort((a,b)=>a-b));
  assert.deepEqual(ledgerPayload.receivingDetailIds.sort((a,b)=>a-b),[11,31]);
  assert.deepEqual(ledgerResult.data.receivingRecordIds.sort((a,b)=>a-b),[replacement.id,ledgerBatch.id].sort((a,b)=>a-b));
  await pc.waitForURL(`${webUrl}/receiving-records`);
  await pc.getByText("暂无符合条件的收货明细",{exact:true}).waitFor();
  await pc.locator(".filter-form .ant-select-selector").click();
  await pc.locator(".ant-select-dropdown:visible .ant-select-item-option-content").filter({hasText:/^已开单$/}).click();
  await pc.getByRole("button",{name:/查\s*询/}).click();
  await ledgerRows.filter({hasText:"A103"}).waitFor();
  assert.equal(await ledgerRows.count(),3);
  for(const checkbox of await ledgerRows.getByRole("checkbox").all())assert.equal(await checkbox.isDisabled(),true);
  await pc.screenshot({path:`${output}/pc-ledger-billed.png`,fullPage:true});
  const deleteLedger=await pc.request.delete(`${webUrl}/api/shipping-note-tasks/${ledgerResult.data.id}`);
  assert.equal((await deleteLedger.json()).success,true);
  await pc.locator(".filter-form .ant-select-selector").click();await pc.locator(".ant-select-dropdown:visible .ant-select-item-option-content").filter({hasText:/^未开单$/}).click();
  await pc.getByRole("button",{name:/查\s*询/}).click();await ledgerRows.filter({hasText:"A103"}).waitFor({state:"hidden"});
  assert.equal(await ledgerRows.count(),2);
  const cancelSource=await pc.request.post(`${webUrl}/api/receiving-records/${replacement.id}/cancel`);
  assert.equal((await cancelSource.json()).success,true);
  await pc.getByRole("button",{name:/刷\s*新/}).click();await ledgerRows.filter({hasText:"A102"}).getByText("缺箱",{exact:true}).waitFor();
  assert.equal(await ledgerRows.filter({hasText:"A102"}).getByRole("checkbox").isDisabled(),true);
  assert.equal(await ledgerRows.filter({hasText:"A102"}).getByText(replacement.recordNo,{exact:true}).count(),0);
  await ledgerRows.filter({hasText:"A102"}).getByText(ledgerBatch.recordNo,{exact:true}).click();
  await pc.waitForURL(`**/receiving-records/${ledgerBatch.id}`);
  assert.deepEqual(errors,[]);
  console.log("PASS unified ledger, receipt-number search, merged batch sources, cross-record shipment, billed/unbilled filters, deletion restoration and receipt audit link");

  // A102 spans two receipts. B205 shares one receipt and the same shipment.
  await mobile.reload();
  await hasText(mobile, "26251");
  await mobile.getByRole("button", { name: "收货", exact: true }).click();
  await receiveBox("26251", "001");
  const reworkBatch = await finishReceipt();
  await pc.goto(`${webUrl}/receiving-records`);
  for (const style of ["A102", "B205"]) {
    await ledgerRows.filter({ hasText: style }).getByRole("checkbox").check();
  }
  await pc.locator(".receiving-action-bar").getByRole("button", { name: /开出货单/ }).click();
  const createOriginal = pc.waitForResponse(r => r.url().endsWith("/api/shipping-note-tasks") && r.request().method() === "POST");
  await ledgerEditor.getByRole("button", { name: "保存任务" }).click();
  const original = (await (await createOriginal).json()).data;
  await pc.waitForURL(`${webUrl}/receiving-records`);
  await pc.goto(`${webUrl}/tasks/shipping-note`);
  const originalRow = pc.locator(`.ant-table-row[data-row-key="${original.id}"]`);
  await originalRow.getByRole("button", { name: "查看明细" }).click();
  const originalDetail = pc.locator(".ant-modal-content").filter({ hasText: "出货单明细：" });
  const returnLine = originalDetail.locator(".ant-table-row").filter({ hasText: "A102" })
    .getByRole("button", { name: "退回重做" });
  await returnLine.click();
  await pc.locator(".ant-modal-confirm").getByRole("button", { name: /取\s*消/ }).click();
  assert.equal((await api(`/shipping-note-tasks/${original.id}`)).totalPairs, 30);
  await returnLine.click();
  await pc.getByPlaceholder("退回原因（选填）").fill("鞋面返工");
  await pc.getByRole("button", { name: "确认退回重做", exact: true }).click();
  await originalDetail.getByText("问题款 · 已退回重做", { exact: true }).waitFor();
  await pc.locator(".ant-modal-confirm").waitFor({ state: "hidden" });
  assert.match(await originalDetail.innerText(), /鞋面返工/);
  assert.match(await originalDetail.innerText(), /1 箱 · 10 双/);
  await pc.screenshot({ path: `${output}/pc-rework.png`, fullPage: true });
  await originalDetail.getByRole("button", { name: /关\s*闭/ }).click();
  await originalRow.getByRole("button", { name: /预\s*览/ }).click();
  await pc.locator(".shipping-note-preview").waitFor();
  for (const selector of [".shipping-note-preview", ".shipping-note-print-root"]) {
    const text = await pc.locator(selector).textContent();
    assert.match(text, /B205/);
    assert.doesNotMatch(text, /A102/);
  }
  await pc.emulateMedia({ media: "print" });
  const printRoot = pc.locator(".shipping-note-print-root");
  await printRoot.waitFor({ state: "visible" });
  assert.match(await printRoot.innerText(), /B205/);
  assert.doesNotMatch(await pc.locator("body").innerText(), /A102|退回重做/);
  await printRoot.screenshot({ path: `${output}/pc-rework-preview.png` });
  await pc.emulateMedia({ media: "screen" });
  await pc.locator(".ant-modal-content").filter({ hasText: "出货单预览：" })
    .getByRole("button", { name: /关\s*闭/ }).click();
  const config = await pc.request.post(`${webUrl}/api/style-configs`, {
    data: { developmentNo: "A102", netWeightPerPair: 0.5, grossWeightPerPair: 0.6 },
  });
  assert.equal((await config.json()).success, true);
  await originalRow.getByRole("button", { name: "查看明细" }).click();
  await originalDetail.getByText("重打外箱贴").click();
  await pc.getByText("退回重做 · 仅补打本款").waitFor();
  await pc.locator(".print-detail-picker").getByText("可打印", { exact: true }).waitFor();
  const labelRows = pc.locator(".print-detail-picker .ant-table-row");
  assert.equal(await labelRows.count(), 1);
  assert.match(await labelRows.innerText(), /A102/);
  await labelRows.locator("input:checked").waitFor({ state: "attached" });
  await pc.evaluate(() => { window.print = () => { document.body.dataset.printRequested = "true"; }; });
  const [printed] = await Promise.all([
    pc.waitForResponse(r => r.url().endsWith("/order-detail-process/batch-print")),
    pc.locator(".print-side-actions").getByRole("button", { name: /打\s*印/ }).click(),
  ]);
  assert.deepEqual(printed.request().postDataJSON(), { orderId: 1, detailIds: [11], processType: 6 });
  assert.equal((await printed.json()).success, true);
  await pc.locator("body[data-print-requested=true]").waitFor();
  await pc.screenshot({ path: `${output}/pc-rework-labels.png`, fullPage: true });
  await mobile.reload();
  await hasText(mobile, "26251");
  await mobile.getByRole("button", { name: "记录", exact: true }).click();
  await mobile.locator(".card.tap").filter({ hasText: reworkBatch.recordNo }).click();
  await hasText(mobile, "问题款 · 已退回重做");
  assert.match(await mobile.locator("body").innerText(), /鞋面返工/);
  await mobile.screenshot({ path: `${output}/mobile-rework.png`, fullPage: true });
  await mobile.getByRole("button", { name: "去收货页", exact: true }).click();
  assert.equal(await mobile.getByPlaceholder("输入箱号或订单号").inputValue(), "26251");
  await receiveBox("26251", "001");
  await receiveBox("26251", "002");
  const remade = await finishReceipt();
  const reshipped = await shipOneLine(remade.id, "A102");
  assert.equal(reshipped.totalPairs, 20);
  assert.notEqual(reshipped.id, original.id);
  assert.deepEqual(reshipped.receivingRecordIds, [remade.id]);
  assert.equal((await api(`/shipping-note-tasks/${original.id}`)).totalPairs, 10);
  await pc.goto(`${webUrl}/tasks/shipping-note`);
  const newNote = pc.locator(`.ant-table-row[data-row-key="${reshipped.id}"]`);
  await newNote.getByRole("button", { name: /预\s*览/ }).click();
  await pc.locator(".shipping-note-preview").waitFor();
  const replacementPrint = await pc.locator(".shipping-note-print-root").textContent();
  assert.match(replacementPrint, /A102/);
  assert.doesNotMatch(replacementPrint, /B205/);
  await pc.locator(".ant-modal-content").filter({ hasText: "出货单预览：" })
    .getByRole("button", { name: /关\s*闭/ }).click();
  await originalRow.getByRole("button", { name: "查看明细" }).click();
  await originalDetail.getByText("问题款 · 已退回重做", { exact: true }).waitFor();
  await originalDetail.getByRole("button", { name: "退回重做", exact: true }).click();
  await pc.getByRole("button", { name: "确认退回重做", exact: true }).click();
  await originalDetail.getByText("全部款已退回，本单仅供查看").waitFor();
  await originalRow.getByText("全部退回", { exact: true }).waitFor();
  assert.equal(await originalRow.getByRole("button", { name: /预\s*览/ }).count(), 0);
  assert.equal((await api(`/shipping-note-tasks/${original.id}`)).reworks.length, 2);
  assert.equal((await api(`/shipping-note-tasks/${reshipped.id}`)).totalPairs, 20);
  assert.deepEqual(errors, []);
  console.log("PASS return one line, keep its issue visible, exclude it from print, select only its labels, receive and ship again");

} catch (error) {
  await mobile.screenshot({ path: `${output}/mobile-failure.png`, fullPage: true });
  await pc.screenshot({ path: `${output}/pc-failure.png`, fullPage: true });
  console.error("MOBILE", await mobile.locator("body").innerText());
  console.error("PC", await pc.locator("body").innerText());
  throw error;
} finally {
  await browser.close();
}
