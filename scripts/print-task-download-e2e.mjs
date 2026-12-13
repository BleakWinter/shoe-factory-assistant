// Print list actions use mocked requests, including manual status changes.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const workbooks = JSON.parse(
  execFileSync(
    "python3",
    [
      "-c",
      `
import base64,io,json,zipfile
result=[]
for part in ['第一份','第二份']:
    output=io.BytesIO()
    with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED) as archive:
        archive.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
        archive.writestr('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        archive.writestr('xl/workbook.xml','<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="订单" sheetId="1" r:id="rId1"/></sheets></workbook>')
        archive.writestr('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
        archive.writestr('xl/worksheets/sheet1.xml','<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>'+part+'</t></is></c></row></sheetData></worksheet>')
    result.append(base64.b64encode(output.getvalue()).decode())
print(json.dumps(result))
`,
    ],
    { encoding: "utf8" },
  ),
).map((data) => Buffer.from(data, "base64"));
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
});
const page = await browser.newPage({
  viewport: { width: 1372, height: 1100 },
  acceptDownloads: true,
});
page.setDefaultTimeout(10000);
const requests = [],
  writes = [],
  errors = [],
  downloads = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("download", (download) => downloads.push(download));
const tasks = [
  {
    id: 201,
    orderId: 101,
    orderNo: "26251",
    originalFileName: "订单26251第一份.xlsx",
    printType: "ORDER",
    status: "PENDING",
    createdAt: "2026-11-27T10:00:00",
  },
  {
    id: 202,
    orderId: 101,
    orderNo: "26251",
    originalFileName: "订单26251第一份.xlsx",
    printType: "PACKING",
    status: "PENDING",
    createdAt: "2026-11-27T10:00:00",
  },
  {
    id: 203,
    orderId: 102,
    orderNo: "26251",
    originalFileName: "订单26251第二份.xlsx",
    printType: "ORDER",
    status: "PRINTED",
    createdAt: "2026-11-28T10:00:00",
  },
  {
    id: 204,
    orderId: 102,
    orderNo: "26251",
    originalFileName: "订单26251第二份.xlsx",
    printType: "PACKING",
    status: "PRINTED",
    createdAt: "2026-11-28T10:00:00",
  },
  {
    id: 205,
    orderId: 103,
    orderNo: "E26103",
    originalFileName: "E26103.xlsx",
    printType: "PACKING",
    status: "FAILED",
    createdAt: "2026-11-28T11:00:00",
  },
  {
    id: 206,
    orderId: 104,
    orderNo: "MISSING",
    originalFileName: "missing.xlsx",
    printType: "ORDER",
    status: "PENDING",
    createdAt: "2026-11-28T12:00:00",
  },
  {
    id: 207,
    orderId: 105,
    orderNo: "EMPTY",
    originalFileName: "empty.xlsx",
    printType: "ORDER",
    status: "PENDING",
    createdAt: "2026-11-28T13:00:00",
  },
].map((task) => ({
  ...task,
  styleNos: ["JCD-195-18-12", "JCD-369-1-08"],
  totalPairs: 48,
  printCount: task.status === "PRINTED" ? 3 : 0,
}));
let holding = true,
  missing = true,
  aborting = false,
  release,
  started,
  releaseAbort,
  abortStarted;
const gate = new Promise((resolve) => {
  release = resolve;
});
const start = new Promise((resolve) => {
  started = resolve;
});
const abortGate = new Promise((resolve) => {
  releaseAbort = resolve;
});
const abortStart = new Promise((resolve) => {
  abortStarted = resolve;
});
await page.route("**/api/**", async (route) => {
  const url = new URL(route.request().url()),
    path = url.pathname;
  if (!path.startsWith("/api/")) return route.continue();
  if (route.request().method() !== "GET") writes.push(path);
  if (path === "/api/orders/development-options") return route.fulfill({ json: { success: true, data: [] } });
  if (path === "/api/print-tasks") return route.fulfill({ json: { success: true, data: tasks } });
  const printed = path.match(/^\/api\/print-tasks\/(\d+)\/printed$/);
  if (printed && route.request().method() === "PATCH") {
    const task = tasks.find((item) => item.id === Number(printed[1]));
    return route.fulfill({ json: { success: true, data: { ...task, status: "PRINTED" } } });
  }
  const matched = path.match(/^\/api\/print-tasks\/(\d+)\/original$/);
  if (matched) {
    const id = Number(matched[1]);
    requests.push(id);
    if (id === 203 && holding) {
      started();
      await gate;
    }
    if (id === 205 && aborting) {
      abortStarted();
      await abortGate;
    }
    try {
      if (id === 206 && missing)
        return await route.fulfill({
          status: 400,
          json: { success: false, message: "原始 Excel 文件不存在或不可读，请重新上传订单" },
        });
      if (id === 207)
        return await route.fulfill({
          contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          body: Buffer.alloc(0),
        });
      const filename =
        id === 203 ? "订单26251第二份.xlsx" : id === 201 ? "订单26251第一份.xlsx" : "E26103.xlsx";
      await route.fulfill({
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers: {
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        },
        body: workbooks[id === 203 ? 1 : 0],
      });
    } catch {
      /* Leaving the page cancels the request. */
    }
    return;
  }
  return route.fulfill({
    json: {
      success: true,
      data: path === "/api/customer-configs" ? [] : { records: [], total: 0, page: 1, size: 20 },
    },
  });
});
const row = (id) => page.locator(`.ant-table-row[data-row-key="${id}"]`);
const downloadButton = (id) => row(id).getByRole("button", { name: /下\s*载/ });
const waitButton = async (id) => {
  await page.waitForFunction((id) => {
    const buttons = document
      .querySelector(`.ant-table-row[data-row-key="${id}"]`)
      ?.querySelectorAll("button");
    return [...(buttons || [])].some(
      (button) => button.title === "下载原始 Excel" && !button.disabled,
    );
  }, id);
};
try {
  await page.goto((process.env.WEB_URL || "http://127.0.0.1:25773") + "/tasks/order");
  await row(101).waitFor();
  assert.equal(requests.length, 0, "do not download files while rendering the table");
  for (const id of [101, 102, 103, 104, 105]) {
    const actions = await row(id).locator("td:last-child button").allTextContents();
    assert.deepEqual(actions.map((label) => label.replace(/\s/g, "")), [
      "在线查看", "下载", "追加一份", "重新上传",
    ]);
  }
  const confirmFlag = (id, label) => row(id).getByRole("button", { name: "确认" + label + "已打印" });
  const popover = page.locator(".ant-popconfirm:visible");
  assert.equal(await row(102).getByRole("button", { name: /已打印/ }).count(), 0);
  assert.equal(await confirmFlag(103, "订单").count(), 0);
  assert.equal(await confirmFlag(103, "装箱单").count(), 1);
  await confirmFlag(101, "订单").click();
  await popover.getByText("26251 · 第1份").waitFor();
  await popover.getByRole("button", { name: /取\s*消/ }).click();
  await popover.waitFor({ state: "hidden" });
  assert.deepEqual(writes, [], "cancelling a confirmation must not change status");
  await row(102).getByText("第2份", { exact: true }).waitFor();
  const statusBefore = await row(102).innerText();
  await page.screenshot({
    path: process.env.DOWNLOAD_SCREENSHOT || "/private/tmp/shoe-print-download-preview.png",
    fullPage: true,
    animations: "disabled",
  });
  const secondDownload = page.waitForEvent("download");
  await downloadButton(102).click();
  await start;
  assert.equal(await downloadButton(101).isDisabled(), true);
  assert.equal(
    await row(102)
      .getByRole("button", { name: /追加一份/ })
      .isDisabled(),
    true,
  );
  await downloadButton(102).dispatchEvent("click");
  assert.deepEqual(requests, [203], "a repeated tap must not duplicate the request");
  holding = false;
  release();
  const second = await secondDownload;
  assert.equal(second.suggestedFilename(), "订单26251第二份.xlsx");
  assert.deepEqual(await readFile(await second.path()), workbooks[1]);
  await waitButton(102);
  assert.equal(await row(102).innerText(), statusBefore);
  const firstDownload = page.waitForEvent("download");
  await downloadButton(101).click();
  const first = await firstDownload;
  assert.equal(first.suggestedFilename(), "订单26251第一份.xlsx");
  assert.deepEqual(await readFile(await first.path()), workbooks[0]);
  await waitButton(101);
  const packingDownload = page.waitForEvent("download");
  await downloadButton(103).click();
  const packing = await packingDownload;
  assert.equal(packing.suggestedFilename(), "E26103.xlsx");
  await waitButton(103);
  const count = downloads.length;
  await downloadButton(104).click();
  await page.getByText("原始 Excel 文件不存在或不可读，请重新上传订单", { exact: true }).waitFor();
  await waitButton(104);
  assert.equal(downloads.length, count);
  missing = false;
  const retryDownload = page.waitForEvent("download");
  await downloadButton(104).click();
  await retryDownload;
  await waitButton(104);
  await downloadButton(105).click();
  await page.getByText("原始 Excel 文件为空，请重新上传订单", { exact: true }).waitFor();
  await waitButton(105);
  assert.equal(downloads.length, count + 1);
  aborting = true;
  await downloadButton(103).click();
  await abortStart;
  await page.getByText("订单管理", { exact: true }).click();
  await page.getByRole("menuitem", { name: /款号列表/ }).click();
  await page.waitForURL("**/order-styles");
  await page.locator(".order-style-page").waitFor();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  releaseAbort();
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  assert.equal(
    downloads.length,
    count + 1,
    "an abandoned request must not start a download on the next page",
  );
  assert.deepEqual(writes, [], "downloads must not generate a PDF or mark anything printed");
  await page.goto((process.env.WEB_URL || "http://127.0.0.1:25773") + "/tasks/order");
  for (const label of ["订单", "装箱单"]) {
    await row(101).getByText("待打印", { exact: true }).waitFor();
    await confirmFlag(101, label).click();
    await popover.getByRole("button", { name: /确\s*认/ }).click();
    await confirmFlag(101, label).waitFor({ state: "detached" });
  }
  await row(101).getByText("已打印", { exact: true }).waitFor();
  assert.deepEqual(writes, ["/api/print-tasks/201/printed", "/api/print-tasks/202/printed"]);
  assert.equal(await row(102).innerText(), statusBefore);
  assert.deepEqual(errors, []);
  console.log(
    "PASS list actions, XLSX downloads, same-number parts, packing-only source, loading guards, error handling, cancellation and separate manual print confirmations",
  );
} finally {
  release();
  releaseAbort();
  await browser.close();
}
