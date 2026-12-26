# Spec Delta

## Purpose

The blog MUST work as a read-only Telegram Mini App: opened inside the
Telegram client it adopts the user's Telegram color scheme and theme palette,
and opened in a regular browser it behaves exactly as before.

## ADDED Requirements

### Requirement: Shared pages bootstrap inside Telegram

The shared layout MUST detect a Telegram launch from the URL fragment (`tgWebAppPlatform` or `tgWebAppData`) in an inline head script, apply the client palette before first paint, and mark `<html>` with a `telegram` class. In-app navigations (full page loads without the fragment) MUST restore Telegram mode from a per-tab `sessionStorage` launch record written at launch and synced on `themeChanged`. In Telegram builds (`TELEGRAM_BUILD=true`), the page MUST include the local Telegram WebApp SDK (`/telegram-web-app.js`) and initialize Telegram integration. Non-Telegram builds MUST NOT include the SDK.

#### Scenario: Palette is applied before first paint

- **WHEN** the launch fragment carries `tgWebAppColorScheme` and `tgWebAppThemeParams`
- **THEN** `<html>` has the `telegram` class and `--tg-theme-*` variables before the first paint, matching the client's color scheme and palette

#### Scenario: Opened from a Telegram chat

- **WHEN** a visitor opens the site from a Telegram menu button or link inside the Telegram client
- **THEN** `<html>` carries the `telegram` class before first paint, and `ready()` and `expand()` are called once the SDK loads

#### Scenario: Navigating inside the Mini App

- **WHEN** a visitor follows an in-app link (a full page load that drops the URL fragment)
- **THEN** the page restores Telegram mode from the per-tab launch record: `<html>` carries the `telegram` class and `--tg-theme-*` variables before the first paint, matching the client's latest palette; `reader-theme` and the system preference remain ignored

#### Scenario: Client theme changes, then the visitor navigates

- **WHEN** a `themeChanged` event re-applies the client palette and the visitor later follows an in-app link
- **THEN** the next page renders with the client's latest scheme and palette, not the launch-time palette

#### Scenario: Opened in a regular browser

- **WHEN** a visitor opens the site in a desktop or mobile browser (no launch fragment)
- **THEN** the `telegram` class is absent, no `ready()` or `expand()` call is made, and no request to telegram.org is issued

#### Scenario: SDK fails to load

- **WHEN** the SDK request fails or is blocked inside Telegram
- **THEN** the page still renders with the client palette applied from the launch fragment

### Requirement: Telegram client colors take precedence inside Telegram

When the `telegram` class is present, the shared design tokens MUST resolve
to the client-provided `--tg-theme-*` variables (with the site's light values
as fallback for missing fields), the `dark` class and `color-scheme` meta
MUST mirror the client's `colorScheme`, and a `themeChanged` event MUST
re-apply scheme, tokens, and chrome colors without a reload. The site theme
toggle MUST be hidden inside Telegram, and the `reader-theme` preference
MUST be neither read nor written.

#### Scenario: Client is in dark mode

- **WHEN** the Telegram client reports `colorScheme: "dark"` with theme params
- **THEN** `<html>` has `dark` (and `telegram`), the `color-scheme` meta reports `dark`, and page surfaces resolve to the client's theme colors

#### Scenario: Client is in light mode

- **WHEN** the Telegram client reports `colorScheme: "light"`
- **THEN** the `dark` class is absent, the `color-scheme` meta reports `light`, and surfaces resolve to the client's light theme colors

#### Scenario: Client theme changes while reading

- **WHEN** the visitor switches the Telegram client between light and dark (or edits the client color palette)
- **THEN** the page follows the new scheme and colors without a reload

#### Scenario: Theme toggle is not offered inside Telegram

- **WHEN** a visitor views any page inside Telegram
- **THEN** the light/dark toggle is not visible and cannot change the presented palette

#### Scenario: Browser view is unaffected

- **WHEN** a visitor opens the site outside Telegram
- **THEN** the light/dark toggle, the `reader-theme` persistence, and the system-preference default behave exactly as before

### Requirement: Telegram chrome colors match the page background

Inside Telegram, the bootstrap MUST call `setHeaderColor("bg_color")` and
`setBackgroundColor("bg_color")`, and MUST call
`setBottomBarColor("bottom_bar_bg_color")` when the client supports Bot API
≥ 7.10.

#### Scenario: Client supports Bot API 7.10 or later

- **WHEN** the Mini App bootstraps on a capable client
- **THEN** header, background, and bottom bar are set to Telegram's `bg_color` keyword

#### Scenario: Client is older than Bot API 7.10

- **WHEN** the Mini App bootstraps on an older client
- **THEN** header and background are still set and the bottom bar call is skipped without throwing
