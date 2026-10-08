import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "src/ipc/bindings"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { "react-hooks": reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    // Presentational code must not reach the backend: IPC belongs to containers.
    files: ["src/components/**/*.{ts,tsx}", "src/features/**/*View.tsx"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@tauri-apps/*"], message: "Views and components must not call Tauri." },
            { group: ["**/ipc/*", "**/ipc"], message: "Only containers may use the ipc layer." },
          ],
        },
      ],
    },
  },
);
