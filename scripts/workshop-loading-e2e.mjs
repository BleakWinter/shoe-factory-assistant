// Controlled responses exercise real mobile scrolling; run against the isolated receiving-test server.
import assert from "node:assert/strict";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.env.MOBILE_URL || "http://127.0.0.1:25774/mobile/";
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
let pageTwoGate = deferred(),
  staleGate = deferred(),
  historyGate = deferred(),
  historyStarted = deferred();
let failSecondPage = true,
  historyMode = "slow",
  historyCalls = 0;
const requests = [];
const frame = () =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const bottom = async () => {
  await page.locator(".content").evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await frame();
};
try {
  const body = await (
    await page.request.get(new URL("/api/workshop/orders?page=1&size=20", base).href)
  ).json();
  const original = body.data.records;
  assert.equal(original.length, 4);
  const prototype = original.find((o) => o.id === 3);
  const clone = (id, no) => ({
    ...structuredClone(prototype),
    id,
    no,
    lines: prototype.lines.map((line, i) => ({ ...structuredClone(line), id: `${id}-${i}` })),
  });
  const all = [
    ...original,
    ...Array.from({ length: 40 }, (_, i) => clone(100 + i, `FIRST-${i}`)),
    clone(9999, "REMOTE-ORDER"),
  ];
  all[4].lines[0].boxes[0].receivedAt = "2026-01-01T10:00:00";
  const response = (records, total, p) => ({
    success: true,
    data: { records, total, page: p, size: 20 },
  });
  await page.route("**/api/workshop/orders?*", async (route) => {
    const url = new URL(route.request().url());
    const p = Number(url.searchParams.get("page")),
      q = url.searchParams.get("keyword") || "";
    assert.equal(url.searchParams.get("size"), "20");
    requests.push({ p, q, boxes: url.searchParams.get("includeCartons") });
    if (q === "stale") {
      await staleGate.promise;
      try {
        await route.fulfill({ json: response([clone(9001, "stale-result")], 1, p) });
      } catch {}
      return;
    }
    if (q === "fresh") {
      await route.fulfill({ json: response([clone(9002, "fresh-result")], 1, p) });
      return;
    }
    let matched = q
      ? all.filter(
          (o) =>
            o.no.toLowerCase().includes(q.toLowerCase()) ||
            o.customer.toLowerCase().includes(q.toLowerCase()) ||
            o.lines.some((l) => l.dev.toLowerCase().includes(q.toLowerCase())),
        )
      : all;
    if (!q && p === 2 && url.searchParams.get("includeCartons") === "false") {
      if (failSecondPage) {
        failSecondPage = false;
        await route.fulfill({ status: 500, json: { success: false, message: "下一页暂时不可用" } });
        return;
      }
      await pageTwoGate.promise;
    }
    try {
      await route.fulfill({
        json: response(matched.slice((p - 1) * 20, p * 20), matched.length, p),
      });
    } catch {}
  });
  const makeRecord = (id, no, withOrder = false) => ({
    id,
    recordNo: no,
    operator: "测试",
    finishedAt: "2026-01-01T10:00:00",
    receivedBoxCount: 1,
    receivedPairs: 10,
    shortBoxCount: 0,
    shippedOrderIds: [],
    shippedDetailIds: [],
    orders: withOrder
      ? [
          {
            orderId: 3,
            orderNo: "26240",
            customerName: "联调客户",
            lines: [
              {
                developmentNo: "B205",
                orderDetailId: 31,
                receivedInRecord: true,
                boxes: [
                  {
                    id: 1,
                    cartonNo: "001",
                    expectedPairs: 10,
                    actualPairs: 10,
                    received: true,
                    receivedAt: "2026-01-01T10:00:00",
                    receivedRecordId: id,
                  },
                ],
              },
            ],
          },
        ]
      : [],
  });
  const history = Array.from({ length: 21 }, (_, i) => makeRecord(5000 + i, `HISTORY-${i}`));
  history[0].shippedOrderIds = [3]; // A cached receipt must not override fresh order status.
  await page.route("**/api/receiving-records?*", async (route) => {
    const url = new URL(route.request().url()),
      p = Number(url.searchParams.get("page"));
    assert.equal(url.searchParams.get("size"), "20");
    historyCalls++;
    historyStarted.resolve();
    const mode = historyMode;
    if (mode === "slow") await historyGate.promise;
    try {
      if (mode === "slow") {
        await route.fulfill({ status: 500, json: { success: false, message: "过期历史错误" } });
        return;
      }
      const scoped = url.searchParams.has("orderId")
        ? [makeRecord(8000, "SCOPED-OLD-HISTORY", true)]
        : history;
      await route.fulfill({ json: response(scoped.slice((p - 1) * 20, p * 20), scoped.length, p) });
    } catch {}
  });
  await page.goto(base);
  await page.getByText("FIRST-0", { exact: true }).waitFor();
  await frame();
  assert.equal(await page.locator(".card.tap").count(), 20);
  assert.equal(requests.filter((r) => r.p > 1).length, 0, "no next page before scrolling");
  assert.equal(historyCalls, 0);
  await page
    .locator(".card.tap")
    .filter({ hasText: "FIRST-0" })
    .getByText("待开单", { exact: true })
    .waitFor();
  const search = page.getByPlaceholder("搜索单号 / 客户 / 开发编号");
  await search.fill("REMOTE");
  await page.getByText("REMOTE-ORDER", { exact: true }).waitFor();
  await search.fill("stale");
  await page.waitForRequest((r) => r.url().includes("keyword=stale"));
  await search.fill("fresh");
  await page.getByText("fresh-result", { exact: true }).waitFor();
  staleGate.resolve();
  await frame();
  assert.equal(await page.getByText("stale-result", { exact: true }).count(), 0);
  await search.fill("");
  await page.getByText("FIRST-0", { exact: true }).waitFor();
  await frame();
  assert.equal(await page.locator(".card.tap").count(), 20);
  await bottom();
  await page.getByRole("alert").filter({ hasText: "下一页暂时不可用" }).waitFor();
  await bottom();
  await frame();
  assert.equal(
    requests.filter((r) => !r.q && r.p === 2 && r.boxes === "false").length,
    1,
    "failed page waits for explicit retry",
  );
  await page.getByRole("button", { name: "重试", exact: true }).click();
  await bottom();
  await bottom();
  assert.equal(
    requests.filter((r) => !r.q && r.p === 2 && r.boxes === "false").length,
    2,
    "duplicate scrolls share one in-flight retry",
  );
  pageTwoGate.resolve();
  await page.getByText("FIRST-35", { exact: true }).waitFor();
  await frame();
  assert.equal(await page.locator(".card.tap").count(), 40);
  assert.ok(await page.locator(".content").evaluate((el) => el.scrollTop > 0));
  assert.equal(requests.filter((r) => !r.q && r.p === 3).length, 0);
  await bottom();
  await page.getByText("REMOTE-ORDER", { exact: true }).waitFor();
  await bottom();
  await frame();
  assert.equal(await page.locator(".card.tap").count(), 45);
  assert.equal(requests.filter((r) => !r.q && r.p > 3).length, 0);
  assert.equal(await page.getByRole("button", { name: "加载更多", exact: true }).count(), 0);
  await page.getByRole("button", { name: "记录", exact: true }).click();
  await historyStarted.promise;
  await page.getByText("正在加载收货记录…", { exact: true }).waitFor();
  await page.getByRole("button", { name: "订单", exact: true }).click();
  historyGate.resolve();
  await page.getByText("FIRST-0", { exact: true }).waitFor();
  await frame();
  assert.equal(await page.getByRole("alert").count(), 0);
  historyMode = "normal";
  await page.getByRole("button", { name: "记录", exact: true }).click();
  await page.getByText("HISTORY-0", { exact: true }).waitFor();
  await frame();
  assert.equal(await page.locator(".card.tap").count(), 20);
  await bottom();
  await page.getByText("HISTORY-20", { exact: true }).waitFor();
  assert.equal(await page.locator(".card.tap").count(), 21);
  await page.getByRole("button", { name: "订单", exact: true }).click();
  await page
    .locator(".card.tap")
    .filter({ hasText: "26240" })
    .getByText("待满箱", { exact: true })
    .waitFor();
  await page.getByText("26240", { exact: true }).click();
  await page.getByRole("button", { name: "收货记录", exact: true }).click();
  await page.getByText("SCOPED-OLD-HISTORY", { exact: true }).waitFor();
  await page.getByRole("button", { name: "订单", exact: true }).first().click();
  await page.getByRole("button", { name: "收货", exact: true }).click();
  await page.getByPlaceholder("输入箱号或订单号").fill("26240");
  await page.locator(".boxgrid button").filter({ hasText: /^001/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "确认已收", exact: true }).click();
  await page.locator(".sessionbar").waitFor();
  await page.getByRole("button", { name: "订单", exact: true }).click();
  await page.getByText("FIRST-0", { exact: true }).waitFor();
  await bottom();
  await page.getByText("FIRST-35", { exact: true }).waitFor();
  await page
    .getByRole("button", { name: /收货/ })
    .filter({ has: page.locator(".badge") })
    .click();
  await page.getByPlaceholder("输入箱号或订单号").fill("26240");
  await page.locator(".boxgrid button.on").filter({ hasText: /^001/ }).waitFor();
  assert.equal(
    JSON.parse(await page.evaluate(() => localStorage.getItem("shoe-factory-receiving-draft-v1")))
      .boxes.length,
    1,
  );
  assert.deepEqual(errors, []);
  console.log(
    "PASS true infinite pagination, no preload, deduplication, retry, end stop, full search, stale search cancellation, paged/scoped history and draft preservation",
  );
} catch (error) {
  console.error(await page.locator("body").innerText());
  throw error;
} finally {
  await browser.close();
}
