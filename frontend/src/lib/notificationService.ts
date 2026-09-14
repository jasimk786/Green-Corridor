import { useEffect, useState, useRef } from "react";
import { useToast } from "@/hooks/use-toast";
import { Notification, NotificationSeverity, NotificationType } from "./notificationTypes";

const NOTIFICATION_TIMEOUT = 5000; // Auto-dismiss after 5 seconds

export type UseNotificationReturn = {
  notifications: Notification[];
  unreadCount: number;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  addNotification: (notification: Omit<Notification, "id" | "timestamp">) => void;
  dismissNotification: (id: string) => void;
};

export const useNotification = (userRole: string, userId: string): UseNotificationReturn => {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isConnected, setIsConnected] = useState(false);
  const tokenRef = useRef<string | null>(null);
  const { toast } = useToast();

  // Add a new notification
  const addNotification = (notification: Omit<Notification, "id" | "timestamp">) => {
    const newNotification: Notification = {
      ...notification,
      id: `${notification.type}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      timestamp: new Date().toISOString(),
      read: false,
    };

    setNotifications(prev => [newNotification, ...prev]);
    setUnreadCount(prev => prev + 1);
  };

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

  // Connect to SSE endpoint
  useEffect(() => {
    const eventSource = new EventSource(`/api/notification/stream?user_role=${userRole}&user_id=${userId}`);

    eventSource.onopen = () => {
      setIsConnected(true);
    };

    eventSource.onerror = (error) => {
      console.error("SSE error:", error);
      setIsConnected(false);
    };

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type && data.message) {
          addNotification({
            type: data.type as NotificationType,
            title: data.title || "Notification",
            message: data.message,
            severity: data.severity as NotificationSeverity || "medium",
            action: data.action,
            relatedId: data.relatedId,
            relatedType: data.relatedType as "trip" | "user" | "device" | "ambulance",
          });
        }
      } catch (e) {
        console.error("Failed to parse SSE message:", e);
      }
    };

    // Cleanup on unmount
    return () => {
      eventSource.close();
    };
  }, [userRole, userId]);

  return {
    notifications,
    unreadCount,
    markAsRead,
    markAllAsRead,
    addNotification,
    dismissNotification,
  };
};