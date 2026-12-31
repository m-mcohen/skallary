// Settings. Each is compared by what its own read returns, and no line shows a value: a salary, a tax
// figure or a folder stays in memory.
import { getBackupStatus } from "../../services/backupService.js";
import { getHouseholdFeatures } from "../../services/householdFeaturesService.js";
import { getDashboardLayout, getPageLayout } from "../../services/layoutService.js";
import { getHealthPotState } from "../../services/potService.js";
import { getSalarySettings } from "../../services/salarySettingsService.js";
import {
  getBankGraceDays, getCharityPotStored, getHousehold, getIncludePartnerAccounts, getLaunchBrowser,
  getLifestyleGroupsStored, getMaaserFloorCents, getSeedStatus, getStarterFiling, getTaxProfile, getZelleMemoNames,
} from "../../services/settingsService.js";
import { line, type Action, type ActionContext, type ActionTable } from "./common.js";

const setting = (thingId: string, said: string | ((c: ActionContext) => string), read: () => unknown): Action => ({
  look: () => read(),
  entries: (c) => [line("setting", thingId, null, typeof said === "string" ? said : said(c))],
});

// The other fields of this read come from the clock.
const seedDate = () => {
  const { lastSeedAt, windowMonths } = getSeedStatus();
  return { lastSeedAt, windowMonths };
};

export const settingRows: ActionTable = {
  "PUT /settings/household": setting("household", "Changed the household names", getHousehold),
  "POST /settings/include-partner": setting("include-partner", "Changed whether your partner's own accounts count", getIncludePartnerAccounts),

  "POST /settings/salary": setting("salary-settings", "Changed the salary settings", getSalarySettings),
  "POST /settings/income": setting("salary", "Changed the salary", getSalarySettings),
  "PUT /settings/tax": setting("tax", "Changed the tax settings", getTaxProfile),

  "PUT /settings/charity-pot": setting("charity-pot", "Changed the Charity settings", getCharityPotStored),
  "POST /settings/maaser-floor": setting("charity-floor", "Changed the amount kept in the charity account", getMaaserFloorCents),

  "PUT /pots/hsa": setting("hsa", "Changed the HSA settings", getHealthPotState),
  "PUT /pots/hsa/account": setting("hsa-account", "Changed the HSA's account", getHealthPotState),
  "DELETE /pots/hsa/accounts/:id": setting("hsa-earlier", "Removed an earlier HSA account", getHealthPotState),
  "PUT /pots/hsa/limits/:year": {
    look: () => getHealthPotState().limits,
    entries: (c) => [line("setting", `hsa-limit:${c.params.year}`, null, `Changed the HSA limit for ${Number(c.params.year)}`)],
  },

  "PUT /settings/starter-filing": setting("starter-filing", "Changed the starter filing choice", getStarterFiling),
  "PUT /settings/lifestyle-groups": setting("lifestyle-groups", "Changed the lifestyle groups", getLifestyleGroupsStored),
  "PUT /settings/bank-grace": setting("bank-grace", "Changed how many days to wait before a warning about a bank", getBankGraceDays),
  "PUT /settings/launch-browser": setting("launch-browser", "Changed which browser opens Skallary", getLaunchBrowser),
  "POST /settings/zelle-names": setting("zelle-names", "Changed whether Zelle payments show the person's name", getZelleMemoNames),
  "POST /settings/seed": setting("seed", "Changed the budget review date", seedDate),

  "PUT /settings/page-layout": setting("page-layout", "Changed the pages in the sidebar", getPageLayout),
  "PUT /settings/household-features": setting("household-features", "Changed which extras are on", getHouseholdFeatures),
  "PUT /settings/dashboard-layout": setting("dashboard-layout", "Changed the Dashboard layout", getDashboardLayout),
  "PUT /settings/backups/copy-folder": setting("backup-copy-folder", "Changed where backups are copied", () => getBackupStatus().copyFolder),
};
