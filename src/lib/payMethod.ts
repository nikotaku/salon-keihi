// 売上の支払い方法（現金・QR・クレカ）。画面とテストで共通
export type PayMethod = "cash" | "qr" | "card";

export const PAY_METHODS: { id: PayMethod; label: string }[] = [
  { id: "cash", label: "現金" },
  { id: "qr", label: "QR" },
  { id: "card", label: "クレカ" },
];

export const payMethodLabel = (id: string | null | undefined) => PAY_METHODS.find((m) => m.id === id)?.label ?? "";

/** 支払い方法ごとの合計。選んでいない売上は none に入る */
export function totalsByPayMethod(entries: { pay_method?: string | null; amount: number }[]) {
  const out: Record<PayMethod | "none", number> = { cash: 0, qr: 0, card: 0, none: 0 };
  for (const e of entries) {
    const key = PAY_METHODS.some((m) => m.id === e.pay_method) ? (e.pay_method as PayMethod) : "none";
    out[key] += e.amount;
  }
  return out;
}
