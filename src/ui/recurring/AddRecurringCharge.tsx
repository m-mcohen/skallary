// src/ui/recurring/AddRecurringCharge.tsx -- "Add a recurring charge", on both tabs of the Recurring screen.
//
// One dialog, two ways in:
// - From my spending: pick a payee from the last 12 months that is not part of a recurring charge yet. It is
//   saved exactly as Transactions' "Mark as recurring" saves it (a recurring choice), so the recurring finder
//   shows it from then on, even one paid only once.
// - Not in my spending yet: a charge expected but not paid yet. Every month saves an expected charge
//   (expected_charges); Every year saves a yearly bill, as "Add a yearly bill" does.
// A sentence under the fields says where it will show and when. Nothing is saved until the button is pressed;
// a refusal keeps the dialog open with its reason.
import { PlusIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

import { displayAccountName } from "../../domain/account-display";
import { formatCents } from "../../domain/money";
import { formatShortDate, localDateIso } from "../../domain/period";
import { prepareForRollup } from "../../domain/pipeline";
import { healthInputOf } from "../../domain/pots/health-pot";
import type { BudgetLine } from "../../domain/plan-types";
import { detectRecurring, type Cadence } from "../../domain/recurring";
import { CADENCE_LABELS } from "../../domain/recurring-choices";
import { matchesSearch, spendingCandidates, type SpendingCandidate } from "../../domain/recurring-candidates";
import { recurringTabFor, type RecurringTab } from "../../domain/recurring-tabs";
import { renameMap } from "../../domain/merchants";
import { monthlyShareCents } from "../../domain/yearly-costs";
import { getBudgetLinesUI } from "../lib/db";
import { addExpectedChargeUI, type ExpectedChargeInput } from "../lib/db-expected";
import { addBillUI, type BillInput } from "../lib/db-yearly";
import TakeOutChoice from "../yearly/TakeOutChoice";
import { spendingLines } from "../yearly/words";
import {
  checkExpectedForm, expectedResult, spendingResult, typedCents, type ExpectedFormValues, type Words,
} from "./add-recurring-words";
import { defaultRecurringDataLayer, type RecurringDataLayer } from "./useRecurring";
import type { Db } from "../lib/db";

export interface AddRecurringDataLayer extends Pick<RecurringDataLayer,
  "loadDb" | "getTransactions" | "getAccounts" | "getAdjustments" | "getCategoryMappings"
  | "getRecurringChoices" | "saveRecurringChoice" | "getMerchantRenames" | "getZelleMemoNames"> {
  getBudgetLines: (db: Db, planId: string) => Promise<BudgetLine[]>;
  addExpectedCharge: (input: ExpectedChargeInput) => Promise<unknown>;
  addYearlyBill: (input: BillInput) => Promise<unknown>;
}

const defaultLayer: AddRecurringDataLayer = {
  ...defaultRecurringDataLayer,
  getBudgetLines: getBudgetLinesUI,
  addExpectedCharge: addExpectedChargeUI,
  addYearlyBill: addBillUI,
};

type Mode = "spending" | "expected";

/** The segmented look of the mockup: the chosen side dark, the other plain. */
const SEGMENT = "phone:px-2 phone:text-[0.8rem] h-9 px-3.5 font-semibold aria-pressed:bg-foreground aria-pressed:text-background aria-pressed:hover:bg-foreground aria-pressed:hover:text-background";

function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <ToggleGroup aria-label={label} variant="outline" spacing={0} value={[value]} onValueChange={(v: string[]) => v[0] && onChange(v[0] as T)}>
      {options.map((o) => (
        <ToggleGroupItem key={o.value} value={o.value} className={SEGMENT}>
          {o.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

function Result({ words }: { words: Words[] }) {
  return (
    <p data-testid="add-recurring-result" className="rounded-lg bg-muted px-3 py-2.5 text-sm">
      {words.map((w, i) => (w.strong ? <strong key={i}>{w.text}</strong> : <span key={i}>{w.text}</span>))}
    </p>
  );
}

function Field({ label, children, optional }: { label: string; children: ReactNode; optional?: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-semibold">
        {label}
        {optional && <em className="font-semibold"> (optional)</em>}
      </span>
      {children}
    </div>
  );
}

const times = (n: number) => (n === 1 ? "once" : `${n} times`);

interface Loaded {
  candidates: SpendingCandidate[];
  accountNames: Record<string, string>;
  accounts: { id: string; name: string }[];
  lines: string[];
  lineMonthly: Record<string, number>;
}

export function AddRecurringDialog({ open, from, planId, yearlyBillsOn = true, onClose, onAdded, dataLayer, asOfDate }: {
  open: boolean;
  /** The tab it was opened from: Yearly preselects Every year, Monthly Every month. */
  from: RecurringTab;
  /** The budget whose spending lines the Budget line box offers. */
  planId: string | null;
  /** Off, a yearly charge that is not in the spending yet cannot be added (yearly bills are switched off). */
  yearlyBillsOn?: boolean;
  onClose: () => void;
  /** After a save, with the tab the charge shows on. */
  onAdded: (tab: RecurringTab) => void;
  dataLayer?: Partial<AddRecurringDataLayer>;
  asOfDate?: string;
}) {
  const today = asOfDate ?? localDateIso();
  const deps = useMemo<AddRecurringDataLayer>(() => ({ ...defaultLayer, ...dataLayer }), [dataLayer]);
  const tabCadence: "monthly" | "annual" = from === "yearly" ? "annual" : "monthly";
  const [mode, setMode] = useState<Mode>("spending");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<SpendingCandidate | null>(null);
  const [cadence, setCadence] = useState<Cadence>(tabCadence);
  const [onlyAmount, setOnlyAmount] = useState(false);
  const [expectedCadence, setExpectedCadence] = useState<"monthly" | "annual">(tabCadence);
  const [values, setValues] = useState<ExpectedFormValues>({ name: "", amount: "", line: "", accountId: "", firstPayment: "" });
  // Off to start: a charge not paid yet was never covered by its line, so the line stays as it is unless chosen.
  const [takeOut, setTakeOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const dbRef = useRef<Db | null>(null);
  const onlyId = useId();
  // A change to the form clears the last error: it may be the very thing just fixed.
  const edit = (patch: Partial<ExpectedFormValues>) => {
    setValues((v) => ({ ...v, ...patch }));
    setError(null);
  };

  // Each opening starts fresh, at the tab's rhythm.
  useEffect(() => {
    if (!open) return;
    setMode("spending");
    setSearch("");
    setPicked(null);
    setCadence(tabCadence);
    setOnlyAmount(false);
    setExpectedCadence(tabCadence);
    setValues({ name: "", amount: "", line: "", accountId: "", firstPayment: "" });
    setTakeOut(false);
    setError(null);
    setLoaded(null);
    setLoadError(null);
    let cancelled = false;
    void (async () => {
      try {
        const db = await deps.loadDb();
        dbRef.current = db;
        const [txns, accounts, adjustments, mapping, choices, renames, zelle, budget] = await Promise.all([
          deps.getTransactions(db),
          deps.getAccounts(db),
          deps.getAdjustments(db),
          deps.getCategoryMappings(db),
          deps.getRecurringChoices(db).catch(() => []),
          deps.getMerchantRenames(db).catch(() => []),
          deps.getZelleMemoNames(db).catch(() => false),
          planId ? deps.getBudgetLines(db, planId).catch(() => [] as BudgetLine[]) : Promise.resolve([] as BudgetLine[]),
        ]);
        if (cancelled) return;
        // The server already ran the rules and the pair matcher on these rows.
        const prepared = prepareForRollup(txns, adjustments, accounts, mapping, healthInputOf(accounts, mapping));
        const series = detectRecurring(prepared, mapping, today, choices);
        const names = Object.fromEntries(accounts.map((a) => [a.id, displayAccountName(a.name)]));
        const spendable = accounts.filter((a) => a.includeInSpend !== false);
        setLoaded({
          candidates: spendingCandidates(prepared, mapping, series, today, renameMap(renames, { zelleByMemo: zelle })),
          accountNames: names,
          accounts: spendable.map((a) => ({ id: a.id, name: names[a.id] })).sort((a, b) => a.name.localeCompare(b.name)),
          lines: spendingLines(budget.map((l) => l.planningCategory)),
          lineMonthly: Object.fromEntries(budget.filter((l) => l.period === null).map((l) => [l.planningCategory, l.amountCents])),
        });
      } catch {
        if (!cancelled) setLoadError("Your spending could not be read. Close this and try again.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, deps, planId, tabCadence, today]);

  const shown = useMemo(() => (loaded ? loaded.candidates.filter((c) => matchesSearch(c, search)) : []), [loaded, search]);
  const pick = (c: SpendingCandidate) => {
    setPicked(c);
    // The app's guess, as Mark as recurring preselects it; with none, the tab's rhythm.
    setCadence(c.guess ?? tabCadence);
    setOnlyAmount(false);
    setError(null);
  };
  // Every month and Every year, plus the app's guess when it is another rhythm (weekly, every 2 weeks, every 3 months).
  const cadenceOptions = (["weekly", "biweekly", "monthly", "quarterly", "annual"] as Cadence[])
    .filter((c) => c === "monthly" || c === "annual" || c === picked?.guess || c === cadence)
    .map((c) => ({ value: c, label: CADENCE_LABELS[c] }));

  const cents = typedCents(values.amount);
  const share = expectedCadence === "annual" && cents > 0 && values.firstPayment ? monthlyShareCents({ amountCents: cents, months: [values.firstPayment.slice(5, 7)] }) : 0;
  const room = values.line ? loaded?.lineMonthly[values.line] ?? 0 : 0;
  const yearlyBlocked = mode === "expected" && expectedCadence === "annual" && !yearlyBillsOn;

  const finish = async (work: () => Promise<unknown>, tab: RecurringTab) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await work();
      onAdded(tab);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const save = () => {
    if (mode === "spending") {
      if (!picked) return setError("Pick a charge from the list.");
      const db = dbRef.current;
      if (!db) return;
      return finish(
        () =>
          deps.saveRecurringChoice(db, {
            payeeKey: picked.payeeKey,
            accountId: picked.accountId,
            choice: "recurring",
            cadence,
            label: picked.label,
            // Only charges of about this amount.
            ...(onlyAmount ? { amountCents: picked.amountCents } : {}),
          }),
        recurringTabFor(cadence)
      );
    }
    if (yearlyBlocked) return setError("Yearly bills are switched off, so a yearly charge cannot be added here. Turn them on under Settings, Extras.");
    const checked = checkExpectedForm(values, today);
    if (typeof checked === "string") return setError(checked);
    if (expectedCadence === "monthly") return finish(() => deps.addExpectedCharge(checked), "monthly");
    const takeOutNow = takeOut && share > 0 && share <= room;
    return finish(
      () =>
        deps.addYearlyBill({
          label: checked.label,
          planningCategory: checked.planningCategory,
          payeeKey: checked.label,
          accountId: checked.accountId,
          amountCents: checked.amountCents,
          months: [checked.firstPayment.slice(5, 7)],
          firstDue: checked.firstPayment.slice(0, 7),
          takeOutOfLine: takeOutNow,
        }),
      "yearly"
    );
  };

  const expectedReady = values.name.trim() && cents > 0 && values.firstPayment;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Add a recurring charge</DialogTitle>
          <DialogDescription>
            Add a charge that repeats: pick it from your spending, or enter one you expect. It then shows under Recurring and counts in what is still due.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-w-0 flex-col gap-3">
          <Segmented<Mode>
            label="Where the charge comes from"
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(null);
            }}
            options={[
              { value: "spending", label: "From my spending" },
              { value: "expected", label: "Not in my spending yet" },
            ]}
          />

          {mode === "spending" ? (
            <>
              <Field label="Which charge">
                <Input aria-label="Search a store or company" placeholder="Search a store or company" value={search} onChange={(e) => setSearch(e.target.value)} />
                {loadError ? (
                  <p role="alert" className="text-sm text-destructive">{loadError}</p>
                ) : !loaded ? (
                  <p className="text-sm text-muted-foreground">Looking at your spending.</p>
                ) : shown.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {loaded.candidates.length === 0
                      ? "Every payment from the last 12 months is already part of a recurring charge, or none could be one."
                      : "No store or company matches that search."}
                  </p>
                ) : (
                  <ul aria-label="Charges from your spending" className="max-h-52 overflow-y-auto rounded-lg border">
                    {shown.map((c) => {
                      const on = picked?.payeeKey === c.payeeKey && picked.accountId === c.accountId;
                      return (
                        <li key={`${c.accountId}|${c.payeeKey}`} className="border-b last:border-b-0">
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => pick(c)}
                            className={cn(
                              "grid w-full grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 rounded-md px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              on ? "bg-primary/10 ring-2 ring-primary ring-inset" : "hover:bg-muted"
                            )}
                          >
                            <span className="min-w-0 truncate font-semibold">{c.label}</span>
                            <span className="font-mono tabular-nums">{formatCents(c.amountCents)}</span>
                            <span className="col-span-2 text-xs text-muted-foreground">
                              {loaded.accountNames[c.accountId] ?? "Unknown account"} &middot; last paid {formatShortDate(c.lastPaid, today)} &middot; {times(c.timesInYear)} in the last 12 months
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </Field>
              <Field label="How often">
                <Segmented<Cadence> label="How often" value={cadence} onChange={setCadence} options={cadenceOptions} />
              </Field>
              {picked && (
                <div className="flex items-center gap-2 text-sm">
                  <Checkbox id={onlyId} checked={onlyAmount} onCheckedChange={(c) => setOnlyAmount(c === true)} />
                  <label htmlFor={onlyId}>Only charges of about {formatCents(picked.amountCents)}</label>
                </div>
              )}
              {picked && <Result words={spendingResult(picked.label, picked.lastPaid, cadence, today)} />}
            </>
          ) : (
            <>
              <p className="text-xs text-muted-foreground">
                For a charge you expect but have not paid yet: a new gym, a new phone plan, a bill that starts next month.
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Name">
                  <Input aria-label="Name" value={values.name} onChange={(e) => edit({ name: e.target.value })} placeholder="As it will show on your statement" />
                </Field>
                <Field label="Amount">
                  <Input aria-label="Amount" inputMode="decimal" value={values.amount} onChange={(e) => edit({ amount: e.target.value })} placeholder="$45.00" />
                </Field>
                <LineAndAccount values={values} onChange={(p) => edit({ ...p })} lines={loaded?.lines ?? []} accounts={loaded?.accounts ?? []} />
                <div className="sm:col-span-2">
                  <Field label="How often">
                    <Segmented<"monthly" | "annual">
                      label="How often"
                      value={expectedCadence}
                      onChange={setExpectedCadence}
                      options={[{ value: "monthly", label: "Every month" }, { value: "annual", label: "Every year" }]}
                    />
                  </Field>
                </div>
                <Field label="First payment">
                  <Input aria-label="First payment" type="date" min={today} value={values.firstPayment} onChange={(e) => edit({ firstPayment: e.target.value })} />
                </Field>
              </div>
              {yearlyBlocked && (
                <p className="text-sm text-muted-foreground">Yearly bills are switched off, so a yearly charge cannot be added here. Turn them on under Settings, Extras.</p>
              )}
              {!yearlyBlocked && expectedCadence === "annual" && share > 0 && values.line && (
                <TakeOutChoice line={values.line} shareCents={share} roomCents={room} checked={takeOut} onChange={setTakeOut} />
              )}
              {!yearlyBlocked && expectedReady && (
                <Result words={expectedResult(values.name.trim(), cents, values.firstPayment, expectedCadence, today)} />
              )}
            </>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving || yearlyBlocked}>
            {mode === "spending" ? "Add recurring charge" : "Add expected charge"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Budget line and Paid from, side by side from 640 px. Shared with the edit dialog. */
export function LineAndAccount({ values, onChange, lines, accounts }: {
  values: ExpectedFormValues;
  onChange: (patch: Partial<ExpectedFormValues>) => void;
  lines: string[];
  accounts: { id: string; name: string }[];
}) {
  const accountItems = [{ value: "any", label: "Any account" }, ...accounts.map((a) => ({ value: a.id, label: a.name }))];
  return (
    <>
      <Field label="Budget line">
        <Select value={values.line || null} onValueChange={(v) => onChange({ line: (v as string | null) ?? "" })} items={lines.map((l) => ({ value: l, label: l }))}>
          <SelectTrigger aria-label="Budget line" className="w-full"><SelectValue placeholder="Pick a line" /></SelectTrigger>
          <SelectContent>
            {lines.map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
      <Field label="Paid from" optional>
        <Select value={values.accountId || "any"} onValueChange={(v) => onChange({ accountId: v == null || v === "any" ? "" : (v as string) })} items={accountItems}>
          <SelectTrigger aria-label="Paid from" className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            {accountItems.map((a) => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </Field>
    </>
  );
}

/** The primary button at the top of each Recurring tab, with its dialog. */
export default function AddRecurringCharge({ from, planId, yearlyBillsOn, onAdded, dataLayer, asOfDate }: {
  from: RecurringTab;
  planId: string | null;
  yearlyBillsOn?: boolean;
  onAdded: (tab: RecurringTab) => void;
  dataLayer?: Partial<AddRecurringDataLayer>;
  asOfDate?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <PlusIcon aria-hidden="true" />
        Add a recurring charge
      </Button>
      <AddRecurringDialog
        open={open}
        from={from}
        planId={planId}
        yearlyBillsOn={yearlyBillsOn}
        onClose={() => setOpen(false)}
        onAdded={onAdded}
        dataLayer={dataLayer}
        asOfDate={asOfDate}
      />
    </>
  );
}
