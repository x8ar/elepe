import { AuthContainer } from "./features/auth/AuthContainer";
import { ShelfContainer } from "./features/shelf/ShelfContainer";

/**
 * Application root. Structure only: the turntable and history features mount
 * here in later slices. Visual design is pending the design brief.
 */
export function App() {
  return (
    <main className="app" data-tauri-drag-region>
      <h1>Elepé</h1>
      <p>Nothing is playing.</p>
      <AuthContainer />
      <ShelfContainer />
    </main>
  );
}
