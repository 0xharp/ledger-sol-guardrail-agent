import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { DmkProvider } from "./dmk.js";
import { App } from "./App.js";
import "./styles.css";

// Make crashes visible instead of a blank screen — and print to the console.
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error("[dmk-web] render error:", error);
  }
  render() {
    if (this.state.error) {
      return (
        <main className="wrap">
          <h1>Something crashed</h1>
          <p className="sub">Open the browser console for the full trace. Message:</p>
          <code className="out">{this.state.error.message}</code>
        </main>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <DmkProvider>
        <App />
      </DmkProvider>
    </ErrorBoundary>
  </StrictMode>,
);
