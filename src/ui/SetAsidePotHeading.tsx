// src/ui/SetAsidePotHeading.tsx -- the heading over the set-aside pot's cards on Settings, Salary:
// one feature, "Set-aside pot", with two kinds, each on its own card under its own name (Charity, HSA).
// The setup interview's step uses the same line. Copy only: the stored names stay as they are.
//
// Registries checked: none needed; this is the plain heading and line the other Settings sections
// already draw (AccountsSection, BackupSettings).
export const SET_ASIDE_POT_TITLE = "Set-aside pot";
export const SET_ASIDE_POT_LINE = "Set aside money for one purpose, such as charity or a health savings account (HSA).";

export default function SetAsidePotHeading() {
  return (
    <div>
      <h2 id="set-aside-pot-heading" className="font-heading text-base font-semibold">{SET_ASIDE_POT_TITLE}</h2>
      <p className="text-sm text-muted-foreground">{SET_ASIDE_POT_LINE} Each kind has its own card: switch on the ones you have.</p>
    </div>
  );
}
