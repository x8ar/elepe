# design/

Visual source of truth for Surco.

| Path | Contents |
|------|----------|
| `brief/brand.md` | The design brief (start here) |
| `brief/references/` | Reference images and screenshots |
| `brief/screens/` | One export per screen state (`NN-state-name.png`) |
| `brief/pixel-art/` | Pixel-art sources and sprite sheets |
| `brief/motion/` | GIF/MP4 clips of transitions and animations |
| `tokens/tokens.json` | Design tokens (colors, type, spacing), generated from the brief |

`tokens/tokens.json` is compiled into `ui/src/styles/tokens.css` as `--surco-*` CSS custom properties. Change a token here and it changes across the app.
