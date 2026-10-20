import "@testing-library/jest-dom/vitest";

// jsdom drives requestAnimationFrame with a 60 Hz interval, which suites that
// count timers would see. The scene's frame loop is tested with an injected
// scheduler, so the browser's loop is inert here; a test that wants the real
// loop installs its own (see TurntableContainer.scene.test.tsx).
if (typeof window !== "undefined") {
  window.requestAnimationFrame = () => 0;
  window.cancelAnimationFrame = () => undefined;
}
