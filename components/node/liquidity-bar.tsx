import { Amount } from "~/components/app/ckb-mark";
import { ckb } from "~/lib/format";
import { cn } from "~/lib/utils";

/**
 * A channel's balance as one bar split in two: on the left what this node can pay (its side), on the right what it can
 * still receive (TaskFiber's side), each end labelled with its amount. Reads faster than "pay 20 · receive 380" (tester
 * feedback, 2026-12-08). A side with any CKB keeps a sliver, so it never disappears next to a much bigger one.
 */
export function LiquidityBar({ pay, receive, currency = "CKB", className }: { pay: bigint; receive: bigint; currency?: "CKB" | "RUSD"; className?: string }) {
  const total = pay + receive;
  let payPct = total > 0n ? Number((pay * 1000n) / total) / 10 : 50;
  if (pay > 0n) payPct = Math.max(payPct, 3);
  if (receive > 0n) payPct = Math.min(payPct, 97);
  return (
    <div className={cn("space-y-1.5", className)} data-liquidity-pay={pay.toString()} data-liquidity-receive={receive.toString()}>
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="text-muted-foreground">
          Can pay <Amount value={ckb(pay, 2)} currency={currency} className="font-medium text-white tabular" />
        </span>
        <span className="text-right text-muted-foreground">
          Can receive <Amount value={ckb(receive, 2)} currency={currency} className="font-medium text-white tabular" />
        </span>
      </div>
      <div
        className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full bg-white/10"
        role="img"
        aria-label={`Your node can pay ${ckb(pay, 2)} ${currency} and receive ${ckb(receive, 2)} ${currency} over this channel`}
      >
        {total > 0n && (
          <>
            <div className="h-full bg-white/85 transition-[width] duration-700" style={{ width: `${payPct}%` }} />
            <div className="h-full flex-1 bg-violet-400/45" />
          </>
        )}
      </div>
    </div>
  );
}
