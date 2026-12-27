/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { useNotification } from "./notificationService";
import { Badge } from "@/components/ui/badge";
import { useNavigate } from "react-router-dom";
import { Drawer, DrawerContent, DrawerFooter, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { severityColors } from "./notificationTypes";

export const NotificationBell = ({ userRole, userId }: { userRole: string; userId: string }) => {
  const { notifications, unreadCount, markAsRead: markAsReadFn, markAllAsRead } = useNotification(userRole, userId);
  const navigate = useNavigate();
  const [openDrawer, setOpenDrawer] = React.useState(false);

  // Get unread notifications
  const unreadNotifications = notifications.filter(n => !n.read);

  // Navigate to related record and mark as read
  const handleNotificationClick = (notification: any) => {
    if (notification.relatedType === "trip") {
      navigate(`/driver/trip/${notification.relatedId}`);
    } else if (notification.relatedType === "ambulance") {
      navigate(`/admin/ambulances`);
    }
    markAsReadFn(notification.id);
  };

  return (
    <Drawer
      open={openDrawer}
      onOpenChange={(val) => setOpenDrawer(val)}
      direction="right"
    >
      <DrawerTrigger asChild>
        <button
          onClick={() => setOpenDrawer(!openDrawer)}
          className="flex items-center gap-2 p-2 rounded-md hover:bg-primary/10 transition-colors"
          aria-label="Notifications"
        >
          <svg
            className="h-5 w-5 text-gray-500"
            viewBox="0 0 24 24"
            fill="currentColor"
          >
            <path d="M12 2L2 7h20v2H12v20L2 17H7v-5H2z" />
            <path d="M2 4h5v14a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V4H2z" />
            <circle cx="12" cy="7" r="4" />
          </svg>
          {unreadCount > 0 && (
            <Badge className="h-2 w-2 -top-1 -right-1 bg-red-500 text-xs text-white rounded-full">
              {unreadCount}
            </Badge>
          )}
        </button>
      </DrawerTrigger>
        <DrawerHeader>
          <DrawerTitle>Notifications</DrawerTitle>
          {unreadCount > 0 && (
            <Badge variant="destructive" className="mt-2">
              {unreadCount} {unreadCount === 1 ? "unread" : "unreads"}
            </Badge>
          )}
          {unreadCount > 0 && (
            <button
              onClick={markAllAsRead}
              className="mt-2 text-sm text-primary hover:text-primary/80 font-medium"
              aria-label="Mark all as read"
            >
              Mark all as read
            </button>
          )}
        </DrawerHeader>

        <DrawerContent className="p-4 h-[400px] overflow-y-auto">
          {unreadNotifications.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">
              No new notifications
            </p>
          ) : (
            <div className="space-y-2 max-h-[300px] overflow-y-auto">
              {unreadNotifications.map((notification) => (
                <div
                  key={notification.id}
                  className={`
                    p-3 rounded-md cursor-pointer hover:bg-primary/5 transition-colors ${notification.severity === 'critical' ? 'border-l-4 border-red-500' : ''}
                  `}
                  onClick={() => handleNotificationClick(notification)}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex-shrink-0">
                      <svg
                        className={`h-5 w-5 text-${severityColors[notification.severity]}`
                        }
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M12 2L2 7h20v2H12v20L2 17H7v-5H2z" />
                        <path d="M2 4h5v14a2 2 0 0 0 2 2h2a2 2 0 0 0 2-2V4H2z" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">
                        {notification.title}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        {notification.message}
                        {notification.timestamp && (
                          <span className="ml-1">
                            {new Date(notification.timestamp).toLocaleTimeString()}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DrawerContent>

        <DrawerFooter className="justify-end p-2">
          {unreadCount > 0 && (
            <button
              onClick={markAllAsRead}
              className="text-sm text-primary hover:text-primary/80 font-medium"
              aria-label="Mark all as read"
            >
              Mark all as read
            </button>
          )}
        </DrawerFooter>
    </Drawer>
  );
};