// server/themedHtml.ts
// Writes the saved theme into index.html so the first paint is already right. The page's
// inline script reads it and sets the dark class before anything is drawn; "system" is
// resolved there from the computer's own setting, so it never flashes either.
import type { ThemePreference } from "./services/settingsService.js";

export function withTheme(html: string, theme: ThemePreference): string {
  return html.replace(/<html(?![^>]*\sdata-theme=)/i, `<html data-theme="${theme}"`);
}
