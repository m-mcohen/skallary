// src/ui/help/HelpArticle.tsx -- renders one help article. Shared by the
// slide-in panel (HelpPanel) and the Help section (HelpSection) so a screen's
// help reads the same wherever it is opened. Pure view over src/help data.
import { useEffect } from "react";
import type { HelpScreen } from "../../help/types";
import { articleForFeatures, articleTerms, switchedOffHelpNote } from "../../help/switched-off";
import { yearlySalarySaved } from "../../help/household-words";
import { refreshHouseholdFeatures, useHouseholdFeatures } from "../lib/household-features-store";

const EYEBROW = "text-[10px] phone:text-xs uppercase tracking-wider text-muted-foreground";

export default function HelpArticle({ screen: written }: { screen: HelpScreen }) {
  const features = useHouseholdFeatures();
  // Read the extras again each time an article opens: an skl features command may have switched
  // one since the page loaded, with no window focus change to notice it.
  useEffect(() => { refreshHouseholdFeatures(); }, [written.key]);
  // Sentences about an extra that is switched off are left out, as the screen leaves them out.
  const screen = articleForFeatures(written, features);
  const terms = articleTerms(written, features);
  const offNote = switchedOffHelpNote(screen.key, features, { yearlySalarySaved: yearlySalarySaved() });
  return (
    <article className="flex flex-col gap-5 text-sm" aria-label={`Help for ${screen.title}`}>
      {offNote && (
        <p role="note" className="rounded-md border bg-muted/40 px-3 py-2">
          {offNote} <a href="#/settings/layout" className="underline underline-offset-4">Open Pages and layout</a>
        </p>
      )}
      <section>
        <h3 className={EYEBROW}>What this screen answers</h3>
        <p className="mt-1">{screen.purpose}</p>
      </section>

      {terms.length > 0 && (
        <section>
          <h3 className={EYEBROW}>Key terms</h3>
          <dl className="mt-1 flex flex-col gap-2">
            {terms.map((t) => (
              <div key={t.id}>
                <dt className="font-medium">{t.term}</dt>
                <dd className="text-muted-foreground">{t.definition}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {screen.numbers && screen.numbers.length > 0 && (
        <section>
          <h3 className={EYEBROW}>The numbers on this screen</h3>
          <dl className="mt-1 flex flex-col gap-3">
            {screen.numbers.map((n) => (
              <div key={n.label}>
                <dt className="font-medium">{n.label}</dt>
                <dd className="text-muted-foreground">{n.meaning}</dd>
                <dd className="mt-0.5">
                  <span className="text-muted-foreground">How it is worked out: </span>
                  {n.how}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {screen.howTo && screen.howTo.length > 0 && (
        <section>
          <h3 className={EYEBROW}>How to</h3>
          <div className="mt-1 flex flex-col gap-3">
            {screen.howTo.map((h) => (
              <div key={h.title}>
                <h4 className="font-medium">{h.title}</h4>
                <ol className="mt-1 list-decimal pl-5 text-muted-foreground">
                  {h.steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </section>
      )}

      {screen.dataFrom && (
        <section>
          <h3 className={EYEBROW}>Where the data comes from</h3>
          <p className="mt-1 text-muted-foreground">{screen.dataFrom}</p>
        </section>
      )}

      {screen.limits && screen.limits.length > 0 && (
        <section>
          <h3 className={EYEBROW}>Limits worth knowing</h3>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">
            {screen.limits.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
