# design/

Visual source of truth for Elepé.

| Path | Contents |
|------|----------|
| `brief/brand.md` | The design brief: essence, window, palette, typography, screens, motion |
| `brief/references/` | Inspiration screenshots. **Local only**: git-ignored, because they are third-party work |
| `tokens/tokens.json` | Design tokens (colors, type, spacing) derived from the brief |

## Workflow

1. Drop inspiration screenshots into `brief/references/` and note what you like about each one.
2. The brief (`brand.md`) is written from those references and notes, then reviewed and approved before any visual work starts.
3. Approved values become tokens in `tokens/tokens.json`. They compile into `ui/src/styles/tokens.css` as `--elepe-*` CSS custom properties (`pnpm tokens`). Change a token here and it changes across the app.
