import React, { lazy, Suspense } from "react";

/**
 * The desktop title bar for screens App.jsx does not render: the boot placeholder before
 * the App chunk is in (main.jsx Suspense fallback) and the root crash / recovery screen
 * (ErrorBoundary). Those screens used to leave the window with no bar, no window buttons
 * and no drag region. The bar is loaded lazily (the marketing entry never needs it) and a
 * failed load renders nothing instead of taking the crash screen down with it.
 * Only one of these and App's own bar is ever mounted: they replace each other.
 */
const TitleBar = lazy(() => import("./TitleBar"));

class BarGuard extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {}

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function DesktopTitleBarSlot() {
  return (
    <BarGuard>
      <Suspense fallback={null}>
        <TitleBar />
      </Suspense>
    </BarGuard>
  );
}
