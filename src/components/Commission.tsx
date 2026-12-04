import { useEffect, useMemo, useState } from "react";
import { Download, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { useApp } from "@/hooks/useApp";
import { bookingPay, NO_TYPE, parseRate, parseYen, staffCommission } from "@/lib/commission";
import { downloadCsv, toCsv } from "@/lib/csv";
import { monthEnd, monthLabel, monthStart, yen } from "@/lib/format";
import { fetchBookingReport, fetchCommissionRates, fetchPayRules, fetchSalesTypes, fetchStaff, fetchStaffSalesEntries } from "@/lib/queries";
import { supabase } from "@/lib/supabase";
import { tint, TINT_ROW } from "@/lib/summary";
import type { BookingReport, CommissionRates, SalesType, Staff, StaffPayRule, StaffSalesEntry } from "@/lib/types";
import { describeError } from "@/lib/utils";

const selectClass = "flex h-11 w-full rounded-xl border border-input bg-card px-3 text-base md:h-10 md:text-sm";
const SHOP_KEY = "salon-keihi:commission-shop";
const fmtRate = (n: number | null | undefined) => (n == null ? "" : String(Number(n)));

/** ％の入力欄。フォーカスを外したときに保存する（空にすると消す） */
function RateInput({ value, placeholder, label, onSave }: { value: number | null; placeholder: string; label: string; onSave: (next: number | null) => Promise<boolean> }) {
  const [text, setText] = useState(fmtRate(value));
  useEffect(() => setText(fmtRate(value)), [value]);
  const commit = async () => {
    const parsed = parseRate(text);
    if (parsed === "invalid") {
      toast.error("％は0〜100の数字で入れてください（小数は2桁まで）");
      setText(fmtRate(value));
      return;
    }
    if (parsed === value) return;
    if (!(await onSave(parsed))) setText(fmtRate(value));
  };
  return (
    <div className="relative">
      <Input
        inputMode="decimal"
        aria-label={label}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="h-9 pr-7 text-right tabular md:h-9"
      />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
    </div>
  );
}

/** 円の入力欄（体験・都度払いの1本あたり）。フォーカスを外したときに保存する */
function YenInput({ value, label, onSave }: { value: number | null; label: string; onSave: (next: number | null) => Promise<boolean> }) {
  const [text, setText] = useState(value == null ? "" : String(value));
  useEffect(() => setText(value == null ? "" : String(value)), [value]);
  const commit = async () => {
    const parsed = parseYen(text);
    if (parsed === "invalid") {
      toast.error("金額は0以上の数字で入れてください");
      setText(value == null ? "" : String(value));
      return;
    }
    if (parsed === value) return;
    if (!(await onSave(parsed))) setText(value == null ? "" : String(value));
  };
  return (
    <div className="relative">
      <Input
        inputMode="numeric"
        aria-label={label}
        value={text}
        placeholder="なし"
        onChange={(e) => setText(e.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            (e.target as HTMLInputElement).blur();
          }
        }}
        className="h-9 pr-7 text-right tabular md:h-9"
      />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">円</span>
    </div>
  );
}

/**
 * 歩合（オーナーだけ）：店舗の売上のうち担当つきのものを、種類ごとに ％ をかけて計算する。
 * ％は「種類の標準」と「人ごと」。人ごとに入れてあればそちらを使う。少しずつ入れていけるよう、空欄は「未設定」として合計から外す。
 */
export function Commission() {
  const { month, usableShops, colors } = useApp();
  const [staff, setStaff] = useState<Staff[]>([]);
  const [types, setTypes] = useState<SalesType[]>([]);
  const [rates, setRates] = useState<CommissionRates>({ defaults: {}, perStaff: {} });
  const [entries, setEntries] = useState<StaffSalesEntry[]>([]);
  const [payRules, setPayRules] = useState<StaffPayRule[]>([]);
  const [report, setReport] = useState<BookingReport | null>(null);
  const [reportError, setReportError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [newType, setNewType] = useState("");
  const [shopId, setShopIdState] = useState<string>(() => {
    try {
      return localStorage.getItem(SHOP_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const setShopId = (id: string) => {
    setShopIdState(id);
    try {
      localStorage.setItem(SHOP_KEY, id);
    } catch {
      // 覚えられなくても切り替えはできる
    }
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setReportError("");
    // 予約アプリの実績は、読めなくても他の計算は出す
    const reportPromise = fetchBookingReport(month).catch((error) => {
      if (active) setReportError(describeError(error));
      return null;
    });
    Promise.all([fetchStaff(), fetchSalesTypes(), fetchCommissionRates(), fetchStaffSalesEntries(monthStart(month), monthEnd(month)), fetchPayRules(), reportPromise])
      .then(([s, t, r, e, pr, rep]) => {
        if (!active) return;
        setStaff(s);
        setTypes(t);
        setRates(r);
        setEntries(e);
        setPayRules(pr);
        setReport(rep);
      })
      .catch((error) => toast.error(`読み込めませんでした: ${describeError(error)}`))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [month, reloadKey]);

  // スタッフのいる店舗だけ。最初は覚えている店舗、なければスタッフのいる最初の店舗
  const shopsWithStaff = usableShops.filter((shop) => staff.some((s) => s.shop_id === shop.id));
  const currentShop = shopsWithStaff.find((s) => s.id === shopId) ?? shopsWithStaff[0];
  const shopTypes = useMemo(() => types.filter((t) => t.shop_id === currentShop?.id), [types, currentShop]);
  const shopEntries = useMemo(() => entries.filter((e) => e.shop_id === currentShop?.id), [entries, currentShop]);
  // 歩合なしのスタッフ（設定で「歩合あり」を外した人）は出さない
  const people = staff.filter((s) => s.shop_id === currentShop?.id && s.commission_enabled !== false && (s.is_active || shopEntries.some((e) => e.staff_id === s.id)));
  const results = people.map((person) => {
    const result = staffCommission({ staffId: person.id, entries: shopEntries, types: shopTypes, rates, showEmpty: true });
    const rule = payRules.find((r) => r.staff_id === person.id);
    const booking = rule ? bookingPay(rule, report?.trainers.find((t) => t.id === rule.booking_trainer_id)) : null;
    // 予約アプリの実績で計算する人は、売上の％は使わない
    return { person, result, rule, booking, commission: booking ? booking.total : result.commission };
  });
  const totalCommission = results.reduce((sum, r) => sum + r.commission, 0);
  const bookingTrainers = report?.trainers ?? [];

  const savePayRule = async (staffId: string, patch: Partial<StaffPayRule>) => {
    const cur = payRules.find((r) => r.staff_id === staffId);
    const next = { ...(cur ?? { staff_id: staffId, booking_trainer_id: "", session_fixed: null, single_rate: null, ticket_rate: null, fee_rate: null }), ...patch };
    if (!next.booking_trainer_id) {
      toast.error("予約アプリのトレーナーを選んでください");
      return false;
    }
    const { error } = await supabase.from("salon_staff_pay_rules").upsert({ ...next, updated_at: new Date().toISOString() });
    if (error) {
      toast.error(`保存できませんでした: ${describeError(error)}`);
      return false;
    }
    setPayRules((prev) => [...prev.filter((r) => r.staff_id !== staffId), next]);
    return true;
  };

  const removePayRule = async (person: Staff) => {
    if (!window.confirm(`${person.name}さんを、予約アプリの実績ではなく売上の％で計算するように戻しますか？\n1本あたりの金額・％の設定は消えます。`)) return;
    const { error } = await supabase.from("salon_staff_pay_rules").delete().eq("staff_id", person.id);
    if (error) return toast.error(`保存できませんでした: ${describeError(error)}`);
    setPayRules((prev) => prev.filter((r) => r.staff_id !== person.id));
  };

  const startPayRule = (person: Staff) => {
    // 名前が近いトレーナーがいれば最初から選んでおく
    const guess = bookingTrainers.find((t) => t.name.toLowerCase() === person.name.toLowerCase()) ?? bookingTrainers[0];
    if (!guess) return toast.error(reportError ? `予約アプリにつながりません: ${reportError}` : "予約アプリのトレーナーが見つかりません");
    void savePayRule(person.id, { booking_trainer_id: guess.id });
  };

  const saveStaffRate = async (staffId: string, typeId: string, rate: number | null) => {
    const { error } =
      rate == null
        ? await supabase.from("salon_commission_rates").delete().eq("staff_id", staffId).eq("type_id", typeId)
        : await supabase.from("salon_commission_rates").upsert({ staff_id: staffId, type_id: typeId, rate, updated_at: new Date().toISOString() });
    if (error) {
      toast.error(`保存できませんでした: ${describeError(error)}`);
      return false;
    }
    setRates((prev) => {
      const mine = { ...(prev.perStaff[staffId] ?? {}) };
      if (rate == null) delete mine[typeId];
      else mine[typeId] = rate;
      return { ...prev, perStaff: { ...prev.perStaff, [staffId]: mine } };
    });
    return true;
  };

  const saveDefaultRate = async (typeId: string, rate: number | null) => {
    const { error } =
      rate == null
        ? await supabase.from("salon_type_default_rates").delete().eq("type_id", typeId)
        : await supabase.from("salon_type_default_rates").upsert({ type_id: typeId, rate, updated_at: new Date().toISOString() });
    if (error) {
      toast.error(`保存できませんでした: ${describeError(error)}`);
      return false;
    }
    setRates((prev) => {
      const defaults = { ...prev.defaults };
      if (rate == null) delete defaults[typeId];
      else defaults[typeId] = rate;
      return { ...prev, defaults };
    });
    return true;
  };

  const renameType = async (type: SalesType, name: string) => {
    const next = name.trim();
    if (!next || next === type.name) return;
    const { error } = await supabase.from("salon_sales_types").update({ name: next.slice(0, 40) }).eq("id", type.id);
    if (error) return toast.error(`保存できませんでした: ${describeError(error)}`);
    setTypes((prev) => prev.map((t) => (t.id === type.id ? { ...t, name: next } : t)));
  };

  const addType = async () => {
    const name = newType.trim();
    if (!name || !currentShop) return;
    if (shopTypes.some((t) => t.name === name)) return toast.error("同じ名前の種類があります");
    const sort = Math.max(0, ...shopTypes.map((t) => t.sort_order)) + 1;
    const { error } = await supabase.from("salon_sales_types").insert({ shop_id: currentShop.id, name: name.slice(0, 40), sort_order: sort });
    if (error) return toast.error(`追加できませんでした: ${describeError(error)}`);
    setNewType("");
    setReloadKey((k) => k + 1);
  };

  const removeType = async (type: SalesType) => {
    const used = entries.some((e) => e.type_id === type.id);
    if (!window.confirm(`「${type.name}」を消しますか？${used ? "\nこの種類を付けた売上は残り、「種類なし」になります。" : ""}\n人ごとの％もいっしょに消えます。`)) return;
    const { error } = await supabase.from("salon_sales_types").delete().eq("id", type.id);
    if (error) return toast.error(`消せませんでした: ${describeError(error)}`);
    setReloadKey((k) => k + 1);
  };

  const exportCsv = () => {
    const rows = results.flatMap(({ person, result }) =>
      result.rows.filter((r) => r.sales > 0).map((r) => [person.name, r.name, r.count, r.sales, r.rate ?? "", r.commission ?? ""]),
    );
    const bookingRows = results.flatMap(({ person, booking }) => (booking ? booking.rows.map((r) => [person.name, `予約アプリ：${r.name}`, "", "", r.detail, r.amount]) : []));
    const sums = results.map(({ person, result, commission }) => [person.name, "合計", "", result.sales, "", commission]);
    downloadCsv(`歩合_${currentShop?.name ?? ""}_${month}.csv`, toCsv([["スタッフ", "種類", "件数", "売上", "歩合(%)", "歩合(円)"], ...rows, ...bookingRows, ...sums]));
  };

  if (loading && !staff.length) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-primary" /></div>;
  if (!currentShop) {
    return (
      <Card>
        <CardContent className="text-sm text-muted-foreground">スタッフのいる店舗がありません。「設定 → スタッフ」で登録すると、ここで歩合を計算できます。</CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-[14rem] flex-1">
          <Label htmlFor="commission-shop">店舗</Label>
          <select id="commission-shop" value={currentShop.id} onChange={(e) => setShopId(e.target.value)} className={selectClass}>
            {shopsWithStaff.map((shop) => <option key={shop.id} value={shop.id}>{shop.name}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-right">
            <p className="text-[11px] tracking-wider text-muted-foreground">{monthLabel(month)}に支払う歩合（全員）</p>
            <p className="num text-2xl font-medium">{yen(totalCommission)}</p>
          </div>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!shopEntries.length && !results.some((r) => r.booking)}>
            <Download /> CSV
          </Button>
        </div>
      </div>

      {!shopTypes.length && (
        <Card>
          <CardContent className="text-sm text-muted-foreground">
            まだ売上の種類がありません。下の「売上の種類と標準の％」で、回数券・体験などの種類を作ってください。
          </CardContent>
        </Card>
      )}

      {results.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{monthLabel(month)}の歩合のまとめ</CardTitle>
          </CardHeader>
          <CardContent className="pt-3">
            <table className="w-full text-sm">
              <thead className="text-[11px] text-muted-foreground">
                <tr className="border-b">
                  <th className="py-1.5 text-left font-medium">スタッフ</th>
                  <th className="py-1.5 text-right font-medium">計算のもと</th>
                  <th className="py-1.5 text-right font-medium">支払う歩合</th>
                </tr>
              </thead>
              <tbody>
                {results.map(({ person, result, booking, commission }) => (
                  <tr key={person.id} className="border-b">
                    <td className="py-2">{person.name}</td>
                    <td className="py-2 text-right text-xs text-muted-foreground">{booking ? "予約アプリの実績" : `売上 ${yen(result.sales)}`}</td>
                    <td className="py-2 text-right font-semibold tabular">{yen(commission)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="pt-3 font-bold" colSpan={2}>合計</td>
                  <td className="num pt-3 text-right text-xl font-bold">{yen(totalCommission)}</td>
                </tr>
              </tfoot>
            </table>
          </CardContent>
        </Card>
      )}

      {results.some((r) => r.booking) && (reportError || report?.unassigned_ticket_sessions || report?.unsettled) ? (
        <Card>
          <CardContent className="space-y-1 text-xs text-muted-foreground">
            {reportError && <p>予約アプリの実績を読めませんでした（{reportError}）。予約アプリの実績で計算する人は0円になっています。</p>}
            {!!report?.unsettled && <p>予約アプリで、終わったのに「受講済み」の記録がまだの予約が{report.unsettled}件あります。記録すると歩合に入ります。</p>}
            {!!report?.unassigned_ticket_sessions && <p>「売った人」が決まっていないチケットが、この月に{report.unassigned_ticket_sessions}回使われています（予約アプリの管理画面 → お客さん → チケットの「直す」で決められます）。</p>}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        {results.map(({ person, result, rule, booking, commission }) => (
          <Card key={person.id}>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: colors[currentShop.id] }} />
                {person.name}
                {!person.is_active && <span className="text-xs font-normal text-muted-foreground">（休止中）</span>}
              </CardTitle>
              <div className="text-right">
                <p className="text-[11px] text-muted-foreground">支払う歩合</p>
                <p className="num text-xl font-semibold">{yen(commission)}</p>
              </div>
            </CardHeader>
            <CardContent className="pt-3">
              {rule && booking ? (
                <BookingPayView
                  person={person}
                  rule={rule}
                  booking={booking}
                  trainers={bookingTrainers}
                  detail={report?.trainers.find((t) => t.id === rule.booking_trainer_id)?.ticket_detail ?? []}
                  reportError={reportError}
                  onSave={(patch) => savePayRule(person.id, patch)}
                  onRemove={() => void removePayRule(person)}
                />
              ) : (
              <>
              {result.unsetSales > 0 && (
                <p className="mb-3 rounded-xl px-3 py-2 text-xs" style={{ background: tint(colors[currentShop.id], TINT_ROW) }}>
                  ％が決まっていない売上が {yen(result.unsetSales)} あります（合計には入っていません）
                </p>
              )}
              <table className="w-full text-sm">
                <thead className="text-[11px] text-muted-foreground">
                  <tr className="border-b">
                    <th className="py-1.5 text-left font-medium">種類</th>
                    <th className="py-1.5 text-right font-medium">売上</th>
                    <th className="w-24 py-1.5 pl-3 text-right font-medium">歩合</th>
                    <th className="py-1.5 text-right font-medium">金額</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={row.typeId} className="border-b last:border-0">
                      <td className="py-2">
                        {row.name}
                        {row.count > 0 && <span className="ml-1 text-[11px] text-muted-foreground">{row.count}件</span>}
                      </td>
                      <td className="py-2 text-right tabular">{row.sales ? yen(row.sales) : <span className="text-muted-foreground">—</span>}</td>
                      <td className="py-1.5 pl-3">
                        {row.typeId === NO_TYPE ? (
                          <span className="block text-right text-[11px] text-muted-foreground">種類を付けると計算</span>
                        ) : (
                          <RateInput
                            label={`${person.name}さんの${row.name}の歩合`}
                            value={rates.perStaff[person.id]?.[row.typeId] ?? null}
                            placeholder={rates.defaults[row.typeId] != null ? `標準${fmtRate(rates.defaults[row.typeId])}` : "未設定"}
                            onSave={(next) => saveStaffRate(person.id, row.typeId, next)}
                          />
                        )}
                      </td>
                      <td className="py-2 text-right font-semibold tabular">
                        {row.commission == null ? (row.sales ? <span className="text-xs font-normal text-muted-foreground">未設定</span> : "—") : yen(row.commission)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-2 flex items-baseline justify-between border-t-2 pt-2">
                <span className="text-sm font-bold">合計（支払う額）</span>
                <span className="text-xs text-muted-foreground">売上 {yen(result.sales)}</span>
                <span className="num text-lg font-bold">{yen(result.commission)}</span>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">歩合の欄が空なら、その種類の「標準の％」を使います。人によって違うときだけ入れてください。</p>
              <button type="button" className="mt-2 text-[11px] text-primary underline-offset-2 hover:underline" onClick={() => startPayRule(person)}>
                予約アプリの実績（体験1本いくら・都度払い％・チケット消化％・指名料％）で計算する
              </button>
              </>
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>売上の種類と標準の％（{currentShop.name}）</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            売上を入れるときに「種類」で選べます。標準の％は、人ごとに決めていないときに使います。空欄のままでもかまいません（その種類は「未設定」になります）。
          </p>
          {shopTypes.map((type) => (
            <div key={type.id} className="flex items-center gap-2">
              <Input defaultValue={type.name} aria-label="種類の名前" onBlur={(e) => void renameType(type, e.target.value)} className="flex-1" />
              <div className="w-28">
                <RateInput label={`${type.name}の標準の歩合`} value={rates.defaults[type.id] ?? null} placeholder="未設定" onSave={(next) => saveDefaultRate(type.id, next)} />
              </div>
              <Button type="button" variant="ghost" size="icon" onClick={() => void removeType(type)} aria-label={`${type.name}を消す`}>
                <Trash2 size={15} />
              </Button>
            </div>
          ))}
          <form
            className="flex items-center gap-2 border-t pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              void addType();
            }}
          >
            <Input value={newType} onChange={(e) => setNewType(e.target.value)} placeholder="新しい種類（例：物販・延長）" className="flex-1" />
            <Button type="submit" size="sm" disabled={!newType.trim()}>
              <Plus /> 追加
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

/** 予約アプリの実績で計算する人のカード中身 */
function BookingPayView(props: {
  person: Staff;
  rule: StaffPayRule;
  booking: ReturnType<typeof bookingPay>;
  trainers: { id: string; name: string }[];
  detail: { customer: string; label: string; count: number; unit: number }[];
  reportError: string;
  onSave: (patch: Partial<StaffPayRule>) => Promise<boolean>;
  onRemove: () => void;
}) {
  const { person, rule, booking, trainers, detail, onSave, onRemove } = props;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">予約アプリで「受講済み」にした回から計算します（当日・無断キャンセルは入りません）。売上の％は使いません。</p>
      <table className="w-full text-sm">
        <tbody>
          {booking.rows.map((row) => (
            <tr key={row.key} className="border-b last:border-0">
              <td className="py-2">
                {row.name}
                <span className="block text-[11px] text-muted-foreground">{row.detail}</span>
              </td>
              <td className="py-2 text-right font-semibold tabular">{yen(row.amount)}</td>
            </tr>
          ))}
          {booking.rows.length > 0 && (
            <tr className="border-t-2">
              <td className="pt-2 text-sm font-bold">合計（支払う額）</td>
              <td className="num pt-2 text-right text-lg font-bold">{yen(booking.total)}</td>
            </tr>
          )}
          {!booking.rows.length && (
            <tr>
              <td className="py-2 text-xs text-muted-foreground">下の欄で、1本あたりの金額や％を入れてください。</td>
            </tr>
          )}
        </tbody>
      </table>
      {detail.length > 0 && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">チケットの内訳</summary>
          <ul className="mt-1 space-y-0.5">
            {detail.map((d, i) => (
              <li key={i}>
                {d.customer}（{d.label}）{d.count}回 × {yen(Math.floor(d.unit))}
              </li>
            ))}
          </ul>
        </details>
      )}
      <div className="space-y-2 rounded-xl border p-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div>
            <Label className="text-[11px]">初回体験 1本</Label>
            <YenInput label={`${person.name}さんの初回体験1本あたり`} value={rule.session_fixed} onSave={(v) => onSave({ session_fixed: v })} />
          </div>
          <div>
            <Label className="text-[11px]">都度払いの料金</Label>
            <RateInput label={`${person.name}さんの都度払いの歩合`} value={rule.single_rate} placeholder="なし" onSave={(v) => onSave({ single_rate: v })} />
          </div>
          <div>
            <Label className="text-[11px]">売ったチケットの消化</Label>
            <RateInput label={`${person.name}さんのチケット消化の歩合`} value={rule.ticket_rate} placeholder="なし" onSave={(v) => onSave({ ticket_rate: v })} />
          </div>
          <div>
            <Label className="text-[11px]">指名料</Label>
            <RateInput label={`${person.name}さんの指名料の歩合`} value={rule.fee_rate} placeholder="なし" onSave={(v) => onSave({ fee_rate: v })} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
          <span>予約アプリのトレーナー</span>
          <select
            value={rule.booking_trainer_id}
            onChange={(e) => void onSave({ booking_trainer_id: e.target.value })}
            className="h-8 rounded-lg border border-input bg-card px-2 text-xs"
            aria-label="予約アプリのトレーナー"
          >
            {!trainers.some((t) => t.id === rule.booking_trainer_id) && <option value={rule.booking_trainer_id}>（読み込めません）</option>}
            {trainers.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <button type="button" className="ml-auto text-primary underline-offset-2 hover:underline" onClick={onRemove}>
            売上の％で計算に戻す
          </button>
        </div>
      </div>
    </div>
  );
}
