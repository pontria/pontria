---

name: Pontria
description: Operations console for servers and HA clusters, neutral Coss theme and petroleum accent.
colors:
background: "#ffffff"
foreground: "#262626"
card: "#ffffff"
primary: "#262626"
primary-foreground: "#fafafa"
muted-foreground: "#686868"
border: "#00000014"
brand: "#0f766e"
success: "#00bb7f"
warning: "#f99c00"
destructive: "#fb2c36"
dark-background: "#141414"
dark-foreground: "#f5f5f5"
dark-brand: "#2dd4bf"
typography:
body:
fontFamily: "Geist Sans, ui-sans-serif, system-ui, sans-serif"
fontSize: "0.875rem"
fontWeight: 400
lineHeight: "1.25rem"
page-title:
fontFamily: "Geist Sans, ui-sans-serif, system-ui, sans-serif"
fontSize: "1.5rem"
fontWeight: 700
lineHeight: "2rem"
letterSpacing: "-0.025em"
metric:
fontFamily: "Geist Sans, ui-sans-serif, system-ui, sans-serif"
fontSize: "1.5rem"
fontWeight: 600
lineHeight: "2rem"
letterSpacing: "-0.025em"
fontFeature: "tabular-nums"
mono:
fontFamily: "Geist Mono, ui-monospace, SFMono-Regular, monospace"
fontSize: "0.75rem"
fontWeight: 400
lineHeight: "1.25rem"
rounded:
sm: "6px"
md: "8px"
lg: "10px"
xl: "14px"
2xl: "16px"
spacing:
xs: "4px"
sm: "8px"
md: "12px"
lg: "16px"
xl: "20px"
2xl: "24px"
3xl: "32px"
components:
button-primary:
backgroundColor: "{colors.primary}"
textColor: "{colors.primary-foreground}"
rounded: "{rounded.lg}"
height: "32px"
padding: "0 12px"
button-outline:
backgroundColor: "{colors.card}"
textColor: "{colors.foreground}"
rounded: "{rounded.lg}"
height: "32px"
padding: "0 12px"
card:
backgroundColor: "{colors.card}"
textColor: "{colors.foreground}"
rounded: "{rounded.2xl}"
padding: "20px"
input:
backgroundColor: "{colors.background}"
textColor: "{colors.foreground}"
rounded: "{rounded.lg}"
height: "30px"
badge-sm:
backgroundColor: "{colors.card}"
textColor: "{colors.muted-foreground}"
rounded: "{rounded.sm}"
height: "18px"
---

# Design System: Pontria

## Overview

**Guiding star: the restrained control room.** Pontria is an operations tool: readability of state, controlled density, and trust take precedence over decorative effects. The neutral Coss theme is retained; personality comes from three measured choices: clean Geist typography, a discreet petroleum accent, and compact data surfaces.

**Key Characteristics:**

- Light and dark themes driven by Coss tokens (`packages/ui/src/globals.css`).
- Single petroleum accent (`#0f766e` light, `#2dd4bf` dark) reserved for the logo, active navigation icon, text selection, and monitoring plot.
- No decorative shadows: 1 px border and 1 px `gap` separation on stat bands.
- Localized labels, dates, and times using the active locale (`en-US` default, `fr-FR` for French) with explicit `UTC` time zone and tabular numbers.

## Colors

Coss neutral palette completed by a brand accent and semantic colors readable in both themes.

### Primary

- **Petroleum** (`#0f766e` light, `#2dd4bf` dark): monogram, active navigation icon, breadcrumb icon, main monitoring curve, text selection. Use in small touches, never as a full-screen fill.

### Neutral

- **Ink** (`#262626`): text and primary buttons in light mode; dark backgrounds at `#141414`.
- **Legendary gray** (`#686868`): secondary text and descriptions.
- **Border** (`#00000014` light, 6% white dark): separation of cards and tables.

### Semantic

- **Success / Warning / Error**: status pills and text (`StatusBadge`), critical numeric values of `StatBand`. Meaning is never conveyed by color alone: every status keeps a dot and a label.
- Charts: `--chart-1` through `--chart-5` in saturated hues (contrast ≥ 3:1 on light and dark backgrounds).

## Typography

**Geist Sans** for the interface and **Geist Mono** for identifiers, fingerprints, addresses, and commands. Loaded via `next/font/google` in `apps/web/app/layout.tsx` (variables `--font-geist-sans` and `--font-geist-mono`).

### Hierarchy

- **Page title**: Geist Sans 24 px, 700, tracking -0.025em, `text-wrap: pretty` on the description.
- **Section title**: 18 px, 600 (cards) or 14 px, 600 (`Section`).
- **Body**: 14 px, 400, line height 1.5.
- **Label / meta**: 12 px, 400-500, `text-muted-foreground`; compact badges 11-12 px minimum.
- **Numbers**: `tabular-nums` systematically for KPIs, tables, dates, and metrics.

## Layout

- Coss shell: collapsible 16 rem sidebar, 3.5 rem sticky header with breadcrumb.
- Centered content `max-w-[1480px]`, padding 16 / 24 / 32 px depending on breakpoint.
- Grids: `StatBand` in 2 columns on mobile then 4 or 5 columns; lists and detail cards in `grid gap-4` to `gap-6`.
- Checkpoints: 390 px (mobile), 768 px (tablet), 1440 px (desktop). No horizontal overflow.

## Elevation & Depth

Single elevation: 1 px border + very light inner shadow inherited from Coss (`shadow-xs/5`). Stat bands use `bg-card` cells separated by `gap-px` on a `bg-border` background.

## Shapes

- Radii: controls 10 px, cards 16 px, compact badges 6 px.
- Solid shapes, no asymmetric corners or colored side stripes.
- Lucide icons 0.577.0, 2 px stroke, 16 px default size.

## Components

- **Buttons**: ink primary, outline secondary, ghost for row actions; destructive button in red outline. One primary button per action area.
- **StatBand** (`apps/web/app/app/stat-band.tsx`): Coss business composition (`Card` + cells) for all numeric summaries (Overview, Backups, Monitoring, Users). `error`/`warning`/`success` tone applied to the value and icon.
- **StatusBadge / StatusDot**: colored dot + label; a single status API for business values.
- **Fields**: `Field` / `FormField` with clear label, tooltip help, and `PasswordInput` (show/hide toggle, labels "Show input" / "Hide input").
- **Navigation**: Coss sidebar, active item on `sidebar-accent` background with petroleum icon; breadcrumb prefixed with the Home icon (`House`) for returning to the overview; keyboard "Skip to content" link.
- **Tables**: `text-muted-foreground` header, sortable headers with `aria-sort`, focusable scrollable container, row links with a vertical clickable area.
- **Monitoring alerts**: compact cards, `h3` title, technical code removed from the main view, outline actions.
- **Theme**: System / Light / Dark selector in the account menu.

## Do's and Don'ts

- **Do**: use Coss tokens (`bg-card`, `text-muted-foreground`, `border`, `ring`) and existing business compositions before adding a primitive.
- **Do**: format dates, times, and numbers with `apps/web/app/app/format.ts` (`formatDateTime`, `formatDate`, `formatNumber`, `plural`).
- **Do**: reserve the petroleum accent for the logo, active navigation, selection, and monitoring plot.
- **Don't**: display raw enum codes or identifiers in the main view; translate them via `StatusBadge` or a localized label from the message catalogs.
- **Don't**: use `(s)` for plurals, em dashes in labels, or dates without an explicit time zone.
- **Don't**: introduce a new palette, a decorative font, or a competing primitive to Coss.
