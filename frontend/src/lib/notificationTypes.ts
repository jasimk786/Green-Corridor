export type NotificationSeverity = "critical" | "high" | "medium" | "low";

export type NotificationType = 
  | "trip-updated"
  | "trip-started"
  | "trip-completed"
  | "emergency-activated"
  | "emergency-cleared"
  | "route-updated"
  | "traffic-diversion"
  | "road-block"
  | "emergency-instruction"
  | "hospital-instruction"
  | "trip-started"
  | "patient-pickup"
  | "critical-emergency"
  | "ambulance-arrival"
  | "patient-dropped"
  | "new-hospital"
  | "new-driver"
  | "new-ambulance"
  | "critical-emergency-tmc"
  | "ambulance-activation"
  | "road-block-tmc"
  | "road-incident"
  | "green-corridor-activation"
  | "blue-corridor-activation"
  | "gps-failure"
  | "lora-failure"
  | "signal-failure";

export interface Notification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  severity: NotificationSeverity;
  timestamp: string;
  read: boolean;
  action?: string;
  relatedId?: string; // Related trip ID, user ID, etc.
  relatedType?: "trip" | "user" | "device" | "ambulance";
}

export const severityIcons: Record<NotificationSeverity, string> = {
  critical: "alert-triangle",
  high: "alert-circle",
  medium: "bell",
  low: "info",
};

export const severityColors: Record<NotificationSeverity, string> = {
  critical: "red-600",
  high: "orange-600",
  medium: "yellow-500",
  low: "blue-500",
};