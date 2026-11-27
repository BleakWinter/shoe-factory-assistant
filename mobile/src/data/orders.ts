import type { Order } from "../types";

export const SHORT_REASONS = ["缺码", "无外箱", "缺双", "待补货", "其他"];

export function createInitialOrders(): Order[] {
  return [
    {
      id: 1,
      no: "26251",
      customer: "华美",
      due: "11-30",
      lines: [
        {
          id: "1-A102",
          dev: "A102",
          pairs: 45,
          sizes: { 36: 5, 37: 9, 38: 9, 39: 9, 40: 9, 41: 4 },
          boxes: [
            { no: "001", exp: 9, act: 9, reason: "" },
            { no: "002", exp: 9, act: 9, reason: "" },
            { no: "003", exp: 9, act: 9, reason: "" },
            { no: "004", exp: 9, act: 9, reason: "" },
            { no: "005", exp: 9, act: 7, reason: "缺码" },
          ],
        },
        {
          id: "1-A103",
          dev: "A103",
          pairs: 60,
          sizes: { 36: 10, 37: 10, 38: 10, 39: 10, 40: 10, 41: 10 },
          boxes: [
            { no: "006", exp: 10, act: 10, reason: "" },
            { no: "007", exp: 10, act: 10, reason: "" },
            { no: "008", exp: 10, act: 10, reason: "" },
            { no: "009", exp: 10, act: 10, reason: "" },
            { no: "010", exp: 10, act: 10, reason: "" },
            { no: "011", exp: 10, act: 10, reason: "" },
          ],
        },
      ],
    },
    {
      id: 2,
      no: "26248",
      customer: "立丰",
      due: "12-05",
      lines: [
        {
          id: "2-A118",
          dev: "A118",
          pairs: 80,
          sizes: { 36: 10, 37: 10, 38: 10, 39: 10, 40: 10, 41: 10, 42: 10, 43: 10 },
          boxes: [
            { no: "001", exp: 10, act: 10, reason: "" },
            { no: "002", exp: 10, act: 10, reason: "" },
            { no: "003", exp: 10, act: 10, reason: "" },
            { no: "004", exp: 10, act: 10, reason: "" },
            { no: "005", exp: 10, act: 10, reason: "" },
            { no: "006", exp: 10, act: 10, reason: "" },
            { no: "007", exp: 10, act: 10, reason: "" },
            { no: "008", exp: 10, act: 10, reason: "" },
          ],
        },
      ],
    },
    {
      id: 3,
      no: "26240",
      customer: "达为",
      due: "12-12",
      lines: [
        {
          id: "3-B205",
          dev: "B205",
          pairs: 30,
          sizes: { 36: 5, 37: 5, 38: 5, 39: 5, 40: 5, 41: 5 },
          boxes: [
            { no: "001", exp: 10, act: 10, reason: "" },
            { no: "002", exp: 10, act: 10, reason: "" },
            { no: "003", exp: 10, act: 1, reason: "待补货" },
          ],
        },
      ],
    },
  ];
}
