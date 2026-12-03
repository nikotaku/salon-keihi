import { PAY_METHODS, totalsByPayMethod, type PayMethod } from "@/lib/payMethod";
import { yen } from "@/lib/format";
import { cn } from "@/lib/utils";

/** 支払い方法を選ぶボタン。もう一度押すと選んでいない状態に戻る */
export function PayMethodPicker({ value, onChange }: { value: PayMethod | ""; onChange: (next: PayMethod | "") => void }) {
  return (
    <div role="radiogroup" aria-label="支払い方法" className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
      {PAY_METHODS.map((m) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={value === m.id}
          onClick={() => onChange(value === m.id ? "" : m.id)}
          className={cn(
            "h-9 rounded-lg text-sm font-medium transition-colors",
            value === m.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}

/** 月の売上を支払い方法ごとに並べる（1行） */
export function PayMethodTotals({ entries }: { entries: { pay_method?: string | null; amount: number }[] }) {
  if (!entries.length) return null;
  const t = totalsByPayMethod(entries);
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground tabular">
      {PAY_METHODS.map((m) => (
        <span key={m.id}>
          {m.label} <b className="font-semibold text-foreground">{yen(t[m.id])}</b>
        </span>
      ))}
      {t.none > 0 && <span>未選択 {yen(t.none)}</span>}
    </p>
  );
}
