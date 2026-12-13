export const SIDEBAR_METRICS_CHANGED_EVENT = "aquachile:sidebar-metrics-changed";
export const SIDEBAR_COLLAPSE_TOGGLED_EVENT = "aquachile:sidebar-collapse-toggled";

export function notifySidebarMetricsChanged() {
  window.dispatchEvent(new Event(SIDEBAR_METRICS_CHANGED_EVENT));
}
