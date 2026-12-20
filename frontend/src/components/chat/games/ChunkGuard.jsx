/**
 * Error boundary for the lazy chat game chunks (the card, the + menu picker). A chunk that
 * cannot load (offline, a deploy replaced it, a blocked request) used to throw up to the chat
 * pane's ErrorBoundary, which took the whole conversation down (or reloaded the page) for one
 * game card. Here the failure stays in its own slot: `fallback(retry)` is drawn instead and
 * `retry()` draws the children again. Render bugs that are not chunk failures are still
 * reported.
 */
import { Component } from "react";
import { isModuleLoadError } from "../../../lib/moduleLoadError";
import { reportReactError } from "../../../lib/sentry";

export class ChunkGuard extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
    this.retry = () => this.setState({ failed: false });
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    if (!isModuleLoadError(error)) {
      try {
        reportReactError(error, info);
      } catch {
        /* reporting is best effort */
      }
    }
    this.props.onError?.(error);
  }

  render() {
    if (this.state.failed) return this.props.fallback ? this.props.fallback(this.retry) : null;
    return this.props.children;
  }
}
