"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AccountGate } from "~/components/app/account-gate";
import { Btn, Field, Input, Notice, Panel, TextArea } from "~/components/app/kit";
import { Crumb, PageHeader } from "~/components/app/section-nav";
import { parseItems, type DraftItem } from "~/components/requester/items-input";
import { api, errorText } from "~/lib/api";
import { ckb } from "~/lib/format";
import { cn } from "~/lib/utils";
import { DEFAULT_SETTINGS, minGoldItems } from "~/server/domain/config";
import { estimateBudget, parseCkb } from "~/server/domain/money";
import { CkbAmount, CkbMark } from "~/components/app/ckb-mark";
import { EMPTY_DRAFT, draftToRequest, type FieldsDraft } from "~/components/requester/fields-draft";
import { ProjectFields } from "~/components/requester/project-fields";
import { TASK_NAMES, TASK_TYPES, type TaskType } from "~/server/domain/categories";

const INSTRUCTIONS = {
  pairwise:
    "Read the prompt and both responses. Choose the response that is more correct, helpful and honest. If both are similar, prefer the one with no factual errors. Optionally mark whether the response you did not choose contains a factual error.",
  image: "Look at the image and choose the label that best describes its main subject. Choose \"other\" when it is neither a cat nor a dog.",
  text: "Read the text and choose the label that fits it best.",
};

const DEFAULT_LABELS: Record<TaskType, string> = { pairwise: "A, B", image: "cat, dog, other", text: "positive, negative, neutral" };
const TASK_BLURBS: Record<TaskType, string> = {
  pairwise: "Which response is better, A or B?",
  image: "One label per image from a fixed set.",
  text: "One label per text: sentiment, intent, moderation.",
};

export default function NewProjectPage() {
  return (
    <AccountGate role="requester">
      <NewProject />
    </AccountGate>
  );
}

function NewProject() {
  const router = useRouter();
  const [taskType, setTaskType] = useState<TaskType>("pairwise");
  const [title, setTitle] = useState("");
  const [instructions, setInstructions] = useState(INSTRUCTIONS.pairwise);
  const [labels, setLabels] = useState("cat, dog, other");
  const [price, setPrice] = useState("0.5");
  const [items, setItems] = useState<DraftItem[]>([]);
  const [source, setSource] = useState<string | null>(null);
  const [sample, setSample] = useState<{ name: string; items: number; gold: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<FieldsDraft>(EMPTY_DRAFT);
  const setField = (patch: Partial<FieldsDraft>) => setFields((f) => ({ ...f, ...patch }));

  const labelSet = taskType === "pairwise" ? ["A", "B"] : labels.split(",").map((l) => l.trim()).filter(Boolean);
  const gold = sample ? sample.gold : items.filter((i) => i.goldAnswer).length;
  const real = sample ? sample.items - sample.gold : items.length - gold;
  const priceShannons = parseCkb(price);
  const estimate = useMemo(() => (priceShannons && real > 0 ? estimateBudget(real, priceShannons, DEFAULT_SETTINGS) : null), [priceShannons, real]);
  const need = minGoldItems(DEFAULT_SETTINGS);

  const switchType = (t: TaskType) => {
    setTaskType(t);
    setInstructions(INSTRUCTIONS[t]);
    setLabels(DEFAULT_LABELS[t]);
    setItems([]);
    setSample(null);
    setSource(null);
  };

  const loadSample = async () => {
    try {
      const { samples } = await api<{ samples: { name: string; title: string; taskType: string; labelSet: string[] | null; instructions: string | null; items: number; gold: number }[] }>("/api/samples");
      const s = samples.find((x) => x.taskType === taskType);
      if (!s) throw new Error("No sample dataset for this task type on this server.");
      setItems([]);
      setSample({ name: s.name, items: s.items, gold: s.gold });
      setSource(`Sample dataset: ${s.items} items, ${s.gold} gold (answers stay on the server)`);
      if (s.labelSet) setLabels(s.labelSet.join(", "));
      if (s.instructions) setInstructions(s.instructions);
      if (!title) setTitle(s.title);
    } catch (e) {
      toast.error(errorText(e));
    }
  };

  const loadFile = async (file: File) => {
    try {
      const parsed = parseItems(await file.text(), file.name);
      setItems(parsed);
      setSample(null);
      setSource(`${file.name}: ${parsed.length} items`);
    } catch (e) {
      toast.error(`Could not read ${file.name}: ${errorText(e)}`);
    }
  };

  const uploadImages = async (files: FileList) => {
    setBusy(true);
    try {
      const form = new FormData();
      for (const f of Array.from(files)) form.append("files", f);
      const res = await fetch("/api/uploads", { method: "POST", body: form });
      const data = (await res.json()) as { files?: { original: string; path: string }[]; error?: { message: string } };
      if (!res.ok || !data.files) throw new Error(data.error?.message ?? "Upload failed");
      setSample(null);
      setItems((cur) => [...cur, ...data.files!.map((f) => ({ payload: { image: f.path, caption: "" }, goldAnswer: null, suggestion: null }))]);
      setSource(`${data.files.length} images uploaded`);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const setGold = (index: number, answer: string | null) => setItems((cur) => cur.map((it, i) => (i === index ? { ...it, goldAnswer: answer } : it)));

  const create = async () => {
    setBusy(true);
    try {
      const r = await api<{ project: { id: string } }>("/api/projects", {
        body: {
          title,
          taskType,
          labelSet: taskType !== "pairwise" ? labelSet : undefined,
          instructions,
          priceCkb: price,
          ...draftToRequest(fields),
          ...(sample
            ? { sample: sample.name }
            : { items: items.map((i) => ({ payload: Object.fromEntries(Object.entries(i.payload).filter(([, v]) => v)), goldAnswer: i.goldAnswer, suggestion: i.suggestion })) }),
        },
      });
      router.push(`/requester/${r.project.id}`);
    } catch (e) {
      toast.error(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-8">
        <PageHeader
          className="mb-0 tf-in"
          crumbs={<Crumb href="/requester">← Projects</Crumb>}
          title="New project"
          description="Describe the work, add the items, set the price. You fund it once over Fiber and pay only for labels that pass their checks; the rest comes back when you close it."
        />
        <Panel label="Task">
          <div className="grid gap-5">
            {/* One column on phones: "classification" is wider than half a phone in Audiowide; three only when they fit. */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-3">
              {TASK_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => switchType(t)}
                  className={cn("rounded-2xl border bg-card/85 p-4 text-left backdrop-blur-md transition-all duration-300 [text-shadow:none]", taskType === t ? "border-red-400 bg-red-500/10 glow-red-soft" : "border-white/10 hover:border-red-400/60")}
                >
                  <div className={cn("font-sans font-semibold text-xl", taskType === t && "text-accent")}>{TASK_NAMES[t]}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{TASK_BLURBS[t]}</div>
                </button>
              ))}
            </div>
            <Field label="Title">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Rate assistant answers" maxLength={120} />
            </Field>
            <Field label="Instructions for workers">
              <TextArea value={instructions} onChange={(e) => setInstructions(e.target.value)} />
            </Field>
            {taskType !== "pairwise" && (
              <Field label="Labels" hint="Comma-separated. Workers press 1–9 for them.">
                <Input value={labels} onChange={(e) => setLabels(e.target.value)} />
              </Field>
            )}
            <Field label={<span className="inline-flex items-center gap-2">Price per label <CkbMark /></span>} hint="Testnet CKB. Workers keep 100% of it; the 12% platform fee is on top.">
              <Input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
            </Field>
          </div>
        </Panel>

        <Panel label="Items" right={source ? <span className="text-xs text-muted-foreground">{source}</span> : null}>
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <Btn type="button" onClick={() => void loadSample()} disabled={busy}>
                Use the sample dataset
              </Btn>
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-2 border-white/90 px-6 py-2.5 font-sans font-semibold text-xs uppercase tracking-wide transition-all duration-300 hover:border-red-400 hover:bg-white/10 hover:text-red-400 hover:glow-red">
                Upload CSV / JSON
                <input type="file" accept=".csv,.json,application/json,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && void loadFile(e.target.files[0])} />
              </label>
              {taskType === "image" && (
                <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-2 border-white/90 px-6 py-2.5 font-sans font-semibold text-xs uppercase tracking-wide transition-all duration-300 hover:border-red-400 hover:bg-white/10 hover:text-red-400 hover:glow-red">
                  Upload images
                  <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="hidden" onChange={(e) => e.target.files?.length && void uploadImages(e.target.files)} />
                </label>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {taskType === "pairwise"
                ? "CSV or JSON with prompt, response_a, response_b and an optional gold column (A or B). Rows with a gold answer are hidden check items."
                : taskType === "text"
                  ? "CSV or JSON with text, an optional context (a product, a conversation) and an optional gold column (one of the labels). Rows with a gold answer are hidden check items."
                  : "Upload images, then mark at least " + need + " of them as gold by choosing their known label below. Or upload CSV / JSON with image (a path on this site) and gold."}{" "}
              An optional suggestion column (your model&apos;s guess) lets workers confirm instead of labelling from scratch: give it on every real item.
            </p>
            {items.length > 0 && (
              <div className="max-h-[420px] overflow-auto border border-white/10">
                <table className="w-full font-mono text-[11px]">
                  <thead className="sticky top-0 bg-card text-left text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">#</th>
                      <th className="px-3 py-2">{taskType === "pairwise" ? "Prompt" : taskType === "text" ? "Text" : "Image"}</th>
                      <th className="px-3 py-2">Gold</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it, i) => (
                      <tr key={i} className="border-t border-white/10">
                        <td className="px-3 py-1.5 text-muted-foreground">{i + 1}</td>
                        <td className="max-w-md truncate px-3 py-1.5">
                          {taskType === "pairwise" ? (
                            it.payload.prompt
                          ) : taskType === "text" ? (
                            it.payload.text
                          ) : (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={it.payload.image} alt="" className="h-10 w-auto" />
                          )}
                        </td>
                        <td className="px-3 py-1.5">
                          <select
                            value={it.goldAnswer ?? ""}
                            onChange={(e) => setGold(i, e.target.value || null)}
                            className="min-h-11 rounded-lg border border-white/15 bg-input/60 px-2 py-1 text-base outline-none focus:border-accent sm:pointer-fine:min-h-0 sm:pointer-fine:text-[11px]"
                          >
                            <option value="">real item</option>
                            {labelSet.map((l) => (
                              <option key={l} value={l}>
                                gold: {l}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Panel>
        {/* Optional groups after the required task and items. */}
        <ProjectFields draft={fields} set={setField} />
      </div>

      <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
        <Panel label="Budget estimate">
          <div className="space-y-2 text-xs">
            <Row k="Items to label" v={String(real)} />
            <Row k="Gold check items" v={`${gold} (need ${need}+)`} warn={gold < need} />
            <Row k={`Labels (× ${DEFAULT_SETTINGS.expectedLabelsPerItem}, an estimate)`} v={estimate ? `${estimate.expectedLabels}` : "—"} />
            <Row k="Worker rewards" v={estimate ? <CkbAmount value={ckb(estimate.labels, 4)} /> : "—"} />
            <Row k="Gold overhead (~10%)" v={estimate ? <CkbAmount value={ckb(estimate.goldOverhead, 4)} /> : "—"} />
            <Row k="Platform fee (12%)" v={estimate ? <CkbAmount value={ckb(estimate.fee, 4)} /> : "—"} />
            <div className="border-t border-white/10 pt-3">
              <div className="flex items-baseline justify-between">
                <span className="font-sans font-semibold uppercase tracking-wider text-[10px] text-muted-foreground">Fund once</span>
                <span className="font-display text-3xl text-white tabular">{estimate ? ckb(estimate.total, 2) : "—"}</span>
              </div>
              <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">You pay only for labels that were paid to workers, plus 12%. The rest is refunded over Fiber when you close the project.</p>
            </div>
          </div>
        </Panel>
        {gold < need && (items.length > 0 || sample) && <Notice tone="warn">Mark at least {need} gold items: {DEFAULT_SETTINGS.qualificationItems} for the qualification test and 2 per batch. About 50 is better.</Notice>}
        <Btn tone="primary" size="lg" className="w-full" disabled={busy || !title.trim() || real === 0 || gold < need || !priceShannons} onClick={() => void create()} chevron>
          {busy ? "Creating" : "Create project"}
        </Btn>
      </aside>
    </div>
  );
}

function Row({ k, v, warn }: { k: string; v: ReactNode; warn?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-muted-foreground">{k}</span>
      <span className={cn("tabular", warn && "text-amber-400")}>{v}</span>
    </div>
  );
}
