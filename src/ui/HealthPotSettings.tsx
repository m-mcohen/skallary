// src/ui/HealthPotSettings.tsx -- the HSA card, the second kind of set-aside pot. Rendered by
// CharityPotSettings, so Settings, Salary and the setup step both show it. Its switch, name,
// account, this year's limit, the month medical spending counts from, and which budget lines
// count as medical spending. Switching on (or changing the account while on) asks first and
// names every figure that can move. Switching on and choosing the account is one save.
//
// Registries checked: searched @shadcn for "settings card switch" (nothing) and "switch"
// (the installed switch and its form examples). Nothing beat the app's own installed Card,
// Switch, Checkbox, Input and Button, the set CharityPotSettings already uses beside it; the
// account choice is a plain select, as in AccountsSection and BenefitsEditor.
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { formatCents, formatCentsNoSymbol, parseDollarsToCents } from "../domain/money";
import { localDateIso } from "../domain/period";
import { displayAccountName } from "../domain/account-display";
import { MAASER_CATEGORY } from "../domain/maaser-pot";
import {
  DEFAULT_HEALTH_CATEGORIES, DEFAULT_HEALTH_POT_NAME, limitFor, type HealthPot,
} from "../domain/pots/health-pot";
import type { Account } from "../domain/types";
import { getAccountsUI, getCategoryMappingsUI, loadDb } from "./lib/db";
import {
  forgetHealthAccountUI, getHealthPotUI, saveHealthPotUI, setHealthAccountUI, setHealthLimitUI, type HealthPotState,
} from "./lib/db-pots";
import { useConfirm } from "./ConfirmDialog";

export interface HealthPotDataLayer {
  getState: () => Promise<HealthPotState>;
  savePot: (pot: HealthPot & { accountId?: string | null }) => Promise<HealthPotState>;
  setAccount: (accountId: string | null) => Promise<HealthPotState>;
  forgetAccount: (accountId: string) => Promise<HealthPotState>;
  setLimit: (year: number, limitCents: number) => Promise<HealthPotState>;
  getAccounts: () => Promise<Account[]>;
  /** The budget lines a person can tick. */
  getCategories: () => Promise<string[]>;
}

const defaults: HealthPotDataLayer = {
  getState: getHealthPotUI,
  savePot: saveHealthPotUI,
  setAccount: setHealthAccountUI,
  forgetAccount: forgetHealthAccountUI,
  setLimit: setHealthLimitUI,
  getAccounts: async () => getAccountsUI(await loadDb()),
  getCategories: async () => {
    const mapping = await getCategoryMappingsUI(await loadDb());
    return [...new Set([...DEFAULT_HEALTH_CATEGORIES, ...Object.values(mapping)])].filter(Boolean).sort((a, b) => a.localeCompare(b));
  },
};

const thisMonth = () => localDateIso().slice(0, 7);
const thisYear = () => Number(localDateIso().slice(0, 4));

/** The confirmation's sentences, in order. Shared with `skl hsa on`. */
export function switchOnSentences(accountName: string, shareOfPayPotName: string | null | undefined): string[] {
  return [
    `Deposits into ${accountName} will be read as money set aside in your HSA, not as income, saving or spending.`,
    "If any of them were counted as income or as saving until now, your income totals and your saving totals will go down by those amounts.",
    ...(shareOfPayPotName ? [`What ${shareOfPayPotName} owes is a share of your income, so it will go down with it.`] : []),
    "Your paycheck benefit and your salary figures do not change.",
  ];
}

export default function HealthPotSettings({
  dataLayer, onChanged, shareOfPayPotName,
}: { dataLayer?: Partial<HealthPotDataLayer>; onChanged?: () => void; shareOfPayPotName?: string | null }) {
  const deps = { ...defaults, ...dataLayer };
  const confirm = useConfirm();
  const [state, setState] = useState<HealthPotState | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<string[]>([...DEFAULT_HEALTH_CATEGORIES]);
  const [on, setOn] = useState(false);
  const [name, setName] = useState(DEFAULT_HEALTH_POT_NAME);
  const [accountId, setAccountId] = useState("");
  const [startMonth, setStartMonth] = useState(thisMonth());
  const [ticked, setTicked] = useState<string[]>([...DEFAULT_HEALTH_CATEGORIES]);
  const [limitText, setLimitText] = useState("");
  const [accountError, setAccountError] = useState("");
  const [status, setStatus] = useState("");

  function show(s: HealthPotState) {
    setState(s);
    if (s.pot) {
      setOn(s.pot.on);
      setName(s.pot.name);
      setStartMonth(s.pot.startMonth);
      setTicked([...s.pot.categories]);
    }
    setAccountId(s.accountId ?? "");
    const typed = s.limits.find((l) => l.year === thisYear());
    setLimitText(typed ? formatCentsNoSymbol(typed.limitCents) : "");
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [s, a, c] = await Promise.all([
        deps.getState().catch(() => null),
        deps.getAccounts().catch(() => [] as Account[]),
        deps.getCategories().catch(() => [...DEFAULT_HEALTH_CATEGORIES]),
      ]);
      if (cancelled) return;
      // Anything unreadable leaves the card as it starts: off, with no accounts listed.
      if (s && Array.isArray(s.limits) && Array.isArray(s.earlierAccountIds)) show(s);
      setAccounts(Array.isArray(a) ? a : []);
      setCategories(Array.isArray(c) ? c : [...DEFAULT_HEALTH_CATEGORIES]);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const year = thisYear();
  const live = accounts.filter((a) => !a.archived);
  const nameOf = (id: string) => {
    const a = accounts.find((x) => x.id === id);
    return a ? displayAccountName(a.name) : id;
  };
  // The giving category is never offered: it cannot also count as medical spending.
  const offered = categories.filter((c) => c !== MAASER_CATEGORY);
  const limit = state ? limitFor(state.limits, year) : null;
  const wasOn = state?.pot?.on === true;
  const storedAccount = state?.accountId ?? "";

  async function afterSave(s: HealthPotState) {
    show(s);
    setStatus("Saved.");
    onChanged?.();
  }

  async function saveLimitIfTyped(): Promise<boolean> {
    const typed = state?.limits.find((l) => l.year === year);
    if (limitText.trim() === "") return true;
    let cents: number;
    try {
      cents = parseDollarsToCents(limitText);
    } catch {
      setStatus("Type the limit in dollars and cents, like 4,000 or 4000.00.");
      return false;
    }
    if (cents < 0) {
      setStatus("The limit is zero or more.");
      return false;
    }
    if (typed && typed.limitCents === cents && typed.confirmed) return true;
    await afterSave(await deps.setLimit(year, cents));
    return true;
  }

  async function write() {
    const pot: HealthPot = { on, name: name.trim(), startMonth, categories: ticked };
    const accountChanged = accountId !== storedAccount;
    try {
      const potChanged = !state?.pot || state.pot.on !== pot.on || state.pot.name !== pot.name
        || state.pot.startMonth !== pot.startMonth || state.pot.categories.join("\n") !== pot.categories.join("\n");
      if (wasOn && on && accountChanged && !potChanged) {
        await afterSave(await deps.setAccount(accountId || null));
      } else if (accountChanged || (on && !wasOn)) {
        await afterSave(await deps.savePot({ ...pot, accountId: accountId || null }));
      } else if (potChanged) {
        await afterSave(await deps.savePot(pot));
      }
      setAccountError("");
    } catch (e) {
      setAccountError(e instanceof Error ? e.message : String(e));
      setOn(wasOn);
      return;
    }
    try {
      if (on) await saveLimitIfTyped();
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e));
    }
  }

  function save() {
    setStatus("");
    setAccountError("");
    if (name.trim() === "") return setStatus("Give the HSA a name.");
    if (ticked.length === 0) return setStatus("Tick at least one category that counts as medical spending.");
    const switchingOn = on && !wasOn;
    const movingWhileOn = on && wasOn && accountId !== storedAccount && accountId !== "";
    if (switchingOn || movingWhileOn) {
      confirm.ask({
        title: "Switch on the HSA?",
        description: switchOnSentences(accountId ? nameOf(accountId) : "the HSA's account", shareOfPayPotName).join(" "),
        confirmLabel: "Switch on",
        onConfirm: () => void write(),
      });
      return;
    }
    void write();
  }

  function forget(id: string) {
    const shown = nameOf(id);
    confirm.ask({
      title: `Forget ${shown}?`,
      description: "Its deposits and paybacks will no longer count in your HSA. Use this if the account was picked by mistake.",
      confirmLabel: "Forget",
      onConfirm: () => {
        void (async () => {
          try {
            await afterSave(await deps.forgetAccount(id));
          } catch (e) {
            setStatus(e instanceof Error ? e.message : String(e));
          }
        })();
      },
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Health savings account (HSA)</CardTitle>
        <CardDescription>
          Track what goes into your HSA against your yearly limit, and the medical spending it has not yet paid back to you.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <label className="flex items-center gap-3 text-sm">
          <Switch checked={on} onCheckedChange={(c: boolean) => setOn(c)} aria-label="I have an HSA" />
          <span aria-hidden="true">I have an HSA</span>
        </label>
        {/* A refused switch-on reads off again; the server's words stay in view. */}
        {!on && accountError && <span role="alert" className="text-xs text-destructive">{accountError}</span>}
        {on && (
          <>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Name
              <Input aria-label="Name" className="w-64" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              The HSA's account
              <select
                aria-label="The HSA's account"
                className="h-9 w-64 rounded-md border bg-background px-2 text-sm text-foreground"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
              >
                <option value="">Choose an account</option>
                {live.map((a) => (
                  <option key={a.id} value={a.id}>{displayAccountName(a.name)}</option>
                ))}
              </select>
              {(accountError || state?.accountProblem) && (
                <span role="alert" className="text-destructive">{accountError || state?.accountProblem}</span>
              )}
            </label>
            {state && state.earlierAccountIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>Earlier HSA accounts still counted: {state.earlierAccountIds.map(nameOf).join(", ")}.</span>
                {state.earlierAccountIds.map((id) => (
                  <Button key={id} type="button" variant="ghost" size="sm" aria-label={`Forget ${nameOf(id)}`} onClick={() => forget(id)}>
                    Forget
                  </Button>
                ))}
              </div>
            )}
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              My limit for {year}
              <Input aria-label={`My limit for ${year}`} inputMode="decimal" className="w-40 font-mono" value={limitText} onChange={(e) => setLimitText(e.target.value)} />
            </label>
            {limit && limit.carriedFrom !== null && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>Using last year's limit of {formatCents(limit.limitCents)}. Confirm it or type this year's.</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    void (async () => {
                      try {
                        await afterSave(await deps.setLimit(year, limit.limitCents));
                      } catch (e) {
                        setStatus(e instanceof Error ? e.message : String(e));
                      }
                    })();
                  }}
                >
                  Confirm
                </Button>
              </div>
            )}
            {!limit && limitText.trim() === "" && (
              <p className="text-xs text-muted-foreground">Type your limit for {year} to see how much room is left.</p>
            )}
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Count medical spending from
              <Input aria-label="Count medical spending from" type="month" className="w-40" value={startMonth} onChange={(e) => setStartMonth(e.target.value)} />
            </label>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium">What counts as medical spending</legend>
              {offered.map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm">
                  <Checkbox
                    aria-label={c}
                    checked={ticked.includes(c)}
                    onCheckedChange={(v: boolean) => setTicked((prev) => (v ? [...prev.filter((x) => x !== c), c] : prev.filter((x) => x !== c)))}
                  />
                  <span aria-hidden="true">{c}</span>
                </label>
              ))}
            </fieldset>
          </>
        )}
        <div className="flex items-center gap-3">
          <Button onClick={save}>Save HSA</Button>
          <span role="status" className="text-xs text-muted-foreground">{status}</span>
        </div>
        {confirm.dialog}
      </CardContent>
    </Card>
  );
}
