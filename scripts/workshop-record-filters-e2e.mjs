// Controlled mobile receipt history; no production requests or writes.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
});
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
});
const errors = [],
  requests = [];
let orderCalls = 0,
  holdPending = false,
  emptyPartial = false,
  failCancelledPage = true;
let releasePending, pendingStarted;
const pendingGate = new Promise((resolve) => {
  releasePending = resolve;
});
const pendingStart = new Promise((resolve) => {
  pendingStarted = resolve;
});
const statuses = ["待开单", "部分开单", "已完成", "已取消"];
const labels = ["PENDING", "PARTIAL", "DONE", "CANCELLED"];
const records = statuses
  .flatMap((status, group) =>
    Array.from({ length: 23 }, (_, index) => {
      const id = group * 100 + index + 1,
        orderId = id * 10;
      return {
        id,
        status,
        recordNo: `${labels[group]}-${index + 1}`,
        operator: "测试",
        finishedAt: "2026-11-28T20:00:00",
        receivedBoxCount: 2,
        receivedPairs: 20,
        shortBoxCount: 0,
        cancelled: status === "已取消",
        cancellable: status === "待开单",
        shippedOrderIds: status === "已完成" ? [orderId] : [],
        shippedDetailIds:
          status === "已完成"
            ? [orderId + 1, orderId + 2]
            : status === "部分开单"
              ? [orderId + 1]
              : [],
        orders: [
          {
            orderId,
            orderNo: `ORDER-${orderId}`,
            customerName: "测试客户",
            lines: [1, 2].map((n) => ({
              id: `${orderId}-${orderId + n}`,
              developmentNo: status === "部分开单" ? "STYLE-SHARED" : `STYLE-${n}`,
              orderDetailId: orderId + n,
              receivedInRecord: true,
              readyToShip: true,
              boxes: [
                {
                  id: orderId + n,
                  cartonNo: `00${n}`,
                  expectedPairs: 10,
                  actualPairs: 10,
                  received: true,
                  receivedRecordId: id,
                  receivedAt: "2026-11-28T20:00:00",
                },
              ],
            })),
          },
        ],
      };
    }),
  )
  .sort((a, b) => b.id - a.id);
page.on("pageerror", (error) => errors.push(error.message));
await page.route("**/api/workshop/orders?*", (route) => {
  orderCalls++;
  return route.fulfill({ json: { success: true, data: { records: [], total: 0 } } });
});
await page.route("**/api/receiving-records?*", async (route) => {
  const params = new URL(route.request().url()).searchParams;
  const status = params.get("status") || "",
    p = Number(params.get("page"));
  assert.equal(params.get("size"), "20");
  requests.push({ status, p });
  if (holdPending && status === "待开单") {
    pendingStarted();
    await pendingGate;
  }
  try {
    if (status === "已取消" && p === 2 && failCancelledPage) {
      failCancelledPage = false;
      await route.fulfill({ status: 500, json: { success: false, message: "筛选下一页暂时失败" } });
      return;
    }
    const matching =
      emptyPartial && status === "部分开单"
        ? []
        : records.filter((r) => !status || r.status === status);
    await route.fulfill({
      json: {
        success: true,
        data: { records: matching.slice((p - 1) * 20, p * 20), total: matching.length },
      },
    });
  } catch {
    /* Switching filters cancels the old request. */
  }
});
const frame = () =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
const bottom = () =>
  page.locator(".content").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
const cards = page.locator(".card.tap");
const select = page.getByRole("combobox", { name: "收货记录状态" });
const verify = async (status, first, count = 20) => {
  await page.getByText(first, { exact: true }).waitFor();
  await page.getByText("共 23 条", { exact: true }).waitFor();
  assert.equal(await cards.count(), count);
  assert.ok((await cards.locator(".tag").allTextContents()).every((text) => text === status));
};
try {
  await page.goto(process.env.MOBILE_URL || "http://127.0.0.1:25774/mobile/");
  await page.getByRole("button", { name: "记录", exact: true }).tap();
  await page.getByText("共 92 条", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: /^欠箱/ }).count(), 0);
  const callsBeforeFiltering = orderCalls;
  assert.equal(await cards.count(), 20);
  await select.selectOption("已完成");
  await verify("已完成", "DONE-23");
  assert.equal(await page.locator(".content").evaluate((el) => el.scrollTop), 0);
  await bottom();
  await page.getByText("DONE-1", { exact: true }).waitFor();
  await verify("已完成", "DONE-23", 23);
  assert.equal(new Set(await cards.locator(".orderno").allTextContents()).size, 23);
  const endCount = requests.length;
  await bottom();
  await frame();
  await frame();
  assert.equal(requests.length, endCount, "finished filtered history must stop");
  holdPending = true;
  await select.selectOption("待开单");
  await pendingStart;
  await select.selectOption("部分开单");
  await verify("部分开单", "PARTIAL-23");
  releasePending();
  holdPending = false;
  await frame();
  await frame();
  await verify("部分开单", "PARTIAL-23");
  assert.equal(await page.getByText("PENDING-23", { exact: true }).count(), 0);
  await cards.first().getByText("已开单 1 条 · 未开单 1 条", { exact: true }).waitFor();
  await cards.first().tap();
  const lineFilters = page.getByRole("group", { name: "款明细开单状态" });
  const sameStyleLines = page.getByRole("region", { name: "款号 STYLE-SHARED" });
  await sameStyleLines.first().getByText("已开单", { exact: true }).waitFor();
  await sameStyleLines.last().getByText("未开单", { exact: true }).waitFor();
  assert.equal(await sameStyleLines.count(), 2);
  const firstCartons = sameStyleLines.first().getByRole("list", { name: "本次收货箱号" });
  const secondCartons = sameStyleLines.last().getByRole("list", { name: "本次收货箱号" });
  assert.deepEqual(await firstCartons.locator(".record-carton-no").allTextContents(), ["箱 001"]);
  assert.deepEqual(await secondCartons.locator(".record-carton-no").allTextContents(), ["箱 002"]);
  await lineFilters.getByRole("button", { name: "已开单 1 条", exact: true }).tap();
  await sameStyleLines.getByText("箱 001", { exact: true }).waitFor();
  assert.equal(await sameStyleLines.getByText("箱 002", { exact: true }).count(), 0);
  await lineFilters.getByRole("button", { name: "未开单 1 条", exact: true }).tap();
  await sameStyleLines.getByText("箱 002", { exact: true }).waitFor();
  assert.equal(await sameStyleLines.getByText("箱 001", { exact: true }).count(), 0);
  await lineFilters.getByRole("button", { name: "全部 2 条", exact: true }).tap();
  assert.equal(await sameStyleLines.count(), 2);
  await page.getByRole("button", { name: "记录", exact: true }).tap();
  await verify("部分开单", "PARTIAL-23");
  assert.equal(await select.inputValue(), "部分开单", "returning from detail preserves the filter");
  await select.selectOption("待开单");
  await verify("待开单", "PENDING-23");
  await select.selectOption("已取消");
  await verify("已取消", "CANCELLED-23");
  await bottom();
  await page.getByRole("alert").filter({ hasText: "筛选下一页暂时失败" }).waitFor();
  assert.equal(await cards.count(), 20, "failed page keeps the filtered rows");
  await page.getByRole("button", { name: "重试", exact: true }).tap();
  await page.getByText("CANCELLED-1", { exact: true }).waitFor();
  await verify("已取消", "CANCELLED-23", 23);
  await select.selectOption("");
  await page.getByText("共 92 条", { exact: true }).waitFor();
  assert.equal(await cards.count(), 20);
  emptyPartial = true;
  await select.selectOption("部分开单");
  await page.getByText("暂无部分开单的收货记录", { exact: true }).waitFor();
  await page.getByText("共 0 条", { exact: true }).waitFor();
  assert.equal(await cards.count(), 0);
  assert.equal(
    orderCalls,
    callsBeforeFiltering,
    "receipt filters must not load orders for the removed owed tab",
  );
  emptyPartial = false;
  await select.selectOption("已完成");
  await verify("已完成", "DONE-23");
  await page.setViewportSize({ width: 360, height: 780 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  await page.screenshot({
    path: process.env.FILTER_SCREENSHOT || "/private/tmp/shoe-record-filter-ui.png",
  });
  assert.deepEqual(errors, []);
  console.log(
    "PASS receipt history filtering, pagination, retry, stale isolation, and per-line shipment status and filtering for repeated style numbers",
  );
} finally {
  releasePending();
  await browser.close();
}
