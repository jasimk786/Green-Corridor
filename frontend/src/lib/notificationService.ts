import { useEffect, useState, useCallback } from "react";
import { Notification, NotificationSeverity, NotificationType } from "./notificationTypes";
import { realtimeService } from "@/services/realtimeService";

export type UseNotificationReturn = {
  notifications: Notification[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  addNotification: (notification: Omit<Notification, "id" | "timestamp" | "read">) => void;
  dismissNotification: (id: string) => void;
};

export const useNotification = (userRole: string, userId: string): UseNotificationReturn => {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);

  // Add a new notification
  const addNotification = useCallback((notification: Omit<Notification, "id" | "timestamp" | "read">) => {
    const newNotification: Notification = {
      ...notification,
      id: `${notification.type}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      timestamp: new Date().toISOString(),
      read: false,
    };

    setNotifications(prev => [newNotification, ...prev].slice(0, 50));
    setUnreadCount(prev => prev + 1);
  }, []);

  // Mark a specific notification as read
  const markAsRead = (id: string) => {
    setNotifications(prev =>
      prev.map(notification =>
        notification.id === id
          ? { ...notification, read: true }
          : notification
      )
    );
    setUnreadCount(prev => Math.max(0, prev - 1));
  };

  // Mark all notifications as read
  const markAllAsRead = () => {
    setNotifications(prev => prev.map(notification => ({ ...notification, read: true })));
    setUnreadCount(0);
  };

  // Dismiss a specific notification
  const dismissNotification = (id: string) => {
    setNotifications(prev => prev.filter(notification => notification.id !== id));
    setUnreadCount(prev => Math.max(0, prev - 1));
  };

  // Subscribe to real-time SSE hub (uses VITE_API_BASE_URL automatically)
  useEffect(() => {
    if (!userId) return;
    const unsubs = [
      realtimeService.subscribe("trip:started", (d: any) => {
        addNotification({
          type: "emergency" as NotificationType,
          title: "Emergency Trip Started",
          message: `${d.ambulanceNumber || "Ambulance"} dispatched to ${d.hospitalName || "Hospital"}`,
          severity: "high",
          relatedId: d.tripId,
          relatedType: "trip",
        });
      }),
      realtimeService.subscribe("ambulance:destination_reached", (d: any) => {
        addNotification({
          type: "info" as NotificationType,
          title: "Hospital Arrival Confirmed",
          message: `${d.ambulanceNumber || "Ambulance"} arrived at ${d.hospitalName || "hospital"} (${d.totalDurationMin || 1} min)`,
          severity: "low",
          relatedId: d.tripId,
          relatedType: "trip",
        });
      }),
      realtimeService.subscribe("trip:completed", (d: any) => {
        addNotification({
          type: "info" as NotificationType,
          title: "Journey Completed",
          message: `${d.ambulanceNumber || "Ambulance"} trip to ${d.hospitalName || "hospital"} completed`,
          severity: "low",
          relatedId: d.tripId,
          relatedType: "trip",
        });
      }),
      realtimeService.subscribe("trip:auto_cancelled", (d: any) => {
        addNotification({
          type: "warning" as NotificationType,
          title: "Emergency Session Auto-Cancelled",
          message: `${d.ambulanceNumber || "Ambulance"} timed out due to telemetry silence; signals restored.`,
          severity: "medium",
          relatedId: d.tripId,
          relatedType: "trip",
        });
      }),
      realtimeService.subscribe("system:incident_alert", (d: any) => {
        addNotification({
          type: "alert" as NotificationType,
          title: d.type?.replace(/_/g, " ") || "System Alert",
          message: d.description || "Hardware or communication fault detected",
          severity: (String(d.severity || "medium").toLowerCase() as NotificationSeverity),
          relatedType: "device",
        });
      }),
      realtimeService.subscribe("road:incident_reported", (d: any) => {
        addNotification({
          type: "warning" as NotificationType,
          title: `Road ${d.type || "Blockage"} Reported`,
          message: d.description || "Traffic incident reported on corridor",
          severity: "high",
        });
      }),
    ];

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [userRole, userId, addNotification]);

  return {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    addNotification,
    dismissNotification,
  };
};