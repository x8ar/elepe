import { AuthContainer } from "./features/auth/AuthContainer";

/**
 * Application root. Structure only: the shelf, turntable and history features
 * mount here in later slices. Visual design is pending the design brief.
 */
export function App() {
  return (
    <main className="app" data-tauri-drag-region>
      <h1>Surco</h1>
      <p>Nothing is playing. Your shelf will appear here.</p>
      <AuthContainer />
    </main>
  );
}
