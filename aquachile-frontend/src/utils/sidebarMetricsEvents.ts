export const SIDEBAR_METRICS_CHANGED_EVENT = "aquachile:sidebar-metrics-changed";

export function notifySidebarMetricsChanged() {
  window.dispatchEvent(new Event(SIDEBAR_METRICS_CHANGED_EVENT));
}
