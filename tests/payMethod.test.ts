import assert from "node:assert/strict";
import test from "node:test";

import { payMethodLabel, totalsByPayMethod } from "../src/lib/payMethod.ts";

test("支払い方法ごとの合計（未選択・知らない値は none）", () => {
  const t = totalsByPayMethod([
    { pay_method: "cash", amount: 8000 },
    { pay_method: "qr", amount: 5000 },
    { pay_method: "card", amount: 56000 },
    { pay_method: "cash", amount: 2000 },
    { pay_method: null, amount: 3000 },
    { pay_method: "paypay", amount: 1 },
  ]);
  assert.deepEqual(t, { cash: 10000, qr: 5000, card: 56000, none: 3001 });
});

test("支払い方法の表示名", () => {
  assert.equal(payMethodLabel("card"), "クレカ");
  assert.equal(payMethodLabel(null), "");
});
