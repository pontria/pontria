# UI Components

Pontria uses the neutral theme and [Coss UI](https://coss.com/ui) primitives (MIT license, see `packages/ui/LICENSE.coss`) at revision `30e2d2bc4fdfa71087dd9d14cb309323023e7fd2`. Sources are adapted to the monorepo (imports, theme tokens) and versioned in `packages/ui/src`.

## Principle

Before adding a UI element:

1. check the primitives and compositions already present in `packages/ui/src` and `apps/web/app/app`;
2. if a functional equivalent is missing, consult [Coss UI](https://coss.com/ui) then [Coss Particles](https://coss.com/ui/particles);
3. as a last resort, check [shadcn](https://ui.shadcn.com/docs/components) and adapt the sources to the Coss theme;
4. record the provenance, alternatives and tokens in [ui-registry.json](ui-registry.json), then run `pnpm check:ui-registry`.

The manifest is validated by `scripts/check-ui-registry.ts`: unique identifiers, recognized official sources, documented alternatives for any `custom` or `shadcn` component, and existence of the declared files in the repository.

## Current inventory

| Component                                                                                                                                                                                    | Type                 | Main file           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------- |
| `button`, `input`, `card`, `spinner`, `drawer`, `scroll-area`, `select`, `sidebar`, `sheet`, `tooltip`, `separator`, `skeleton`, `breadcrumb`, `table`, `badge`, `empty`, `alert`, `popover` | Coss                 | `packages/ui/src/`  |
| `field`, `section`, `copy-button`, `server-usage`, `overview-refresh`, `stat-band`, `password-input`                                                                                         | Business composition | `apps/web/app/app/` |

The business compositions reuse exclusively Coss primitives and tokens (`card`, `border`, `muted`, `muted-foreground`, `foreground`, `primary`, `ring`, `destructive`, `success`, `warning`, `info`, `brand`, `chart-1` to `chart-5`). Charts are local SVGs with no charting dependency; icons come from `lucide-react` (ISC).

Details of tokens, typography and usage rules are in [DESIGN.md](../DESIGN.md). Test screenshots are generated locally in `test-results/` and are not versioned.
