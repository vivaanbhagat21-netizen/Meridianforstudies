import React from "react";

type Props = {
  children: React.ReactNode;
};

type State = {
  hasError: boolean;
  message: string;
};

/**
 * Top-level React error boundary so unexpected UI exceptions render a recovery
 * screen instead of a blank Electron window.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || "An unexpected error occurred."
    };
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          padding: 32,
          background: "#041525",
          color: "#e6f1ff",
          fontFamily: "system-ui, sans-serif"
        }}
      >
        <div
          style={{
            maxWidth: 520,
            padding: 28,
            borderRadius: 14,
            border: "1px solid rgba(130, 175, 255, 0.25)",
            background: "rgba(9, 30, 52, 0.9)"
          }}
        >
          <h2 style={{ marginTop: 0 }}>Meredian hit an unexpected error</h2>
          <p style={{ opacity: 0.85, lineHeight: 1.5 }}>{this.state.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: 12,
              padding: "10px 18px",
              borderRadius: 8,
              border: "none",
              background: "#38bdf8",
              color: "#041525",
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            Reload Meredian
          </button>
        </div>
      </div>
    );
  }
}
