// 個人の歩合の計算（画面とテストで共通）
import type { BookingTrainerReport, CommissionRates, SalesType, StaffPayRule } from "./types.ts";

export const NO_TYPE = "__none__";

export interface CommissionRow {
  typeId: string; // NO_TYPE は「種類なし」
  name: string;
  sales: number; // その種類の売上合計
  count: number; // 件数
  rate: number | null; // 使う％（人ごと → 種類の標準）。決まっていなければ null
  rateSource: "staff" | "default" | null;
  commission: number | null; // 歩合（円・1円未満切り捨て）。％がなければ null
}

export interface StaffCommission {
  staffId: string;
  sales: number;
  commission: number; // ％が決まっている分の合計
  unsetSales: number; // ％が決まっていない（種類なしを含む）売上
  rows: CommissionRow[];
}

/** 使う％：人ごとに決めてあればそれ、なければ種類の標準。どちらもなければ null */
export function rateFor(rates: CommissionRates, staffId: string, typeId: string) {
  const own = rates.perStaff[staffId]?.[typeId];
  if (own != null) return { rate: own, source: "staff" as const };
  const def = rates.defaults[typeId];
  if (def != null) return { rate: def, source: "default" as const };
  return { rate: null, source: null };
}

/** 1円未満は切り捨て（浮動小数の誤差で 1 円ずれないよう、0.01％単位の整数で計算） */
export function commissionOf(amount: number, rate: number) {
  return Math.floor((amount * Math.round(rate * 100)) / 10000);
}

/**
 * スタッフ1人ぶんの歩合。entries はその月・その店舗の売上（担当つき）。
 * 種類の並びは types の順。売上のない種類は出さない（showEmpty なら出す）。
 */
export function staffCommission(input: {
  staffId: string;
  entries: { staff_id: string | null; type_id: string | null; amount: number }[];
  types: SalesType[];
  rates: CommissionRates;
  showEmpty?: boolean;
}): StaffCommission {
  const mine = input.entries.filter((e) => e.staff_id === input.staffId);
  const sums = new Map<string, { sales: number; count: number }>();
  for (const entry of mine) {
    const key = entry.type_id && input.types.some((t) => t.id === entry.type_id) ? entry.type_id : NO_TYPE;
    const cur = sums.get(key) ?? { sales: 0, count: 0 };
    cur.sales += entry.amount;
    cur.count += 1;
    sums.set(key, cur);
  }
  const rows: CommissionRow[] = [];
  for (const type of input.types) {
    const sum = sums.get(type.id);
    if (!sum && !(input.showEmpty && type.is_active)) continue;
    const { rate, source } = rateFor(input.rates, input.staffId, type.id);
    const sales = sum?.sales ?? 0;
    rows.push({
      typeId: type.id,
      name: type.name,
      sales,
      count: sum?.count ?? 0,
      rate,
      rateSource: source,
      commission: rate == null ? null : commissionOf(sales, rate),
    });
  }
  const none = sums.get(NO_TYPE);
  if (none) rows.push({ typeId: NO_TYPE, name: "種類なし", sales: none.sales, count: none.count, rate: null, rateSource: null, commission: null });
  return {
    staffId: input.staffId,
    sales: rows.reduce((s, r) => s + r.sales, 0),
    commission: rows.reduce((s, r) => s + (r.commission ?? 0), 0),
    unsetSales: rows.filter((r) => r.commission == null).reduce((s, r) => s + r.sales, 0),
    rows,
  };
}

/** 入力された％を読む（空なら null。0〜100、小数2桁まで） */
export function parseRate(text: string): number | null | "invalid" {
  const t = text.normalize("NFKC").replace(/[%％\s]/g, "");
  if (!t) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return "invalid";
  const n = Number(t);
  return n >= 0 && n <= 100 ? n : "invalid";
}

export interface BookingPayRow {
  key: "session" | "single" | "ticket" | "fee";
  name: string;
  detail: string; // 例：「3本 × 2,000円」
  base: number; // かける元（円）。session は本数
  amount: number; // 歩合（円・1円未満切り捨て）
}

/** 予約アプリの実績での歩合。設定が空の項目は出さない */
export function bookingPay(rule: StaffPayRule, report: BookingTrainerReport | undefined) {
  const r = report ?? { trial_sessions: 0, single_sessions: 0, single_value: 0, fee_total: 0, ticket_sessions: 0, ticket_value: 0 };
  const yenText = (n: number) => Math.floor(n).toLocaleString("ja-JP") + "円";
  const rows: BookingPayRow[] = [];
  if (rule.session_fixed != null) {
    rows.push({ key: "session", name: "初回体験", detail: `${r.trial_sessions}本 × ${yenText(rule.session_fixed)}`, base: r.trial_sessions, amount: r.trial_sessions * rule.session_fixed });
  }
  if (rule.single_rate != null) {
    rows.push({ key: "single", name: "都度払い", detail: `${r.single_sessions}本 ${yenText(r.single_value)} × ${Number(rule.single_rate)}%`, base: r.single_value, amount: commissionOf(r.single_value, Number(rule.single_rate)) });
  }
  if (rule.ticket_rate != null) {
    const value = Number(r.ticket_value);
    rows.push({ key: "ticket", name: "売ったチケットの消化", detail: `${r.ticket_sessions}回分 ${yenText(value)} × ${Number(rule.ticket_rate)}%`, base: value, amount: commissionOf(value, Number(rule.ticket_rate)) });
  }
  if (rule.fee_rate != null) {
    rows.push({ key: "fee", name: "指名料", detail: `${yenText(r.fee_total)} × ${Number(rule.fee_rate)}%`, base: r.fee_total, amount: commissionOf(r.fee_total, Number(rule.fee_rate)) });
  }
  return { rows, total: rows.reduce((s, x) => s + x.amount, 0) };
}

/** 円の入力（空なら null、0以上の整数） */
export function parseYen(text: string): number | null | "invalid" {
  const t = text.normalize("NFKC").replace(/[円,\s]/g, "");
  if (!t) return null;
  if (!/^\d+$/.test(t)) return "invalid";
  return Number(t);
}
