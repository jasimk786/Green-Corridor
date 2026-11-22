/**
 * Real-time EventSource service for Green Corridor.
 * Subscribes to backend SSE stream for live ambulance movements,
 * corridor activations, route changes, hospital arrivals, and
 * real-time hardware traffic signal synchronization.
 */

type RealtimeCallback = (data: any) => void;

class RealtimeService {
  private eventSource: EventSource | null = null;
  private listeners: Map<string, Set<RealtimeCallback>> = new Map();
  private isConnecting = false;
  private reconnectTimer: any = null;
  private tripId: string | null = null;
  private lifecycleBound = false;

  private bindLifecycleListeners() {
    if (this.lifecycleBound || typeof document === 'undefined' || typeof window === 'undefined') {
      return;
    }
    this.lifecycleBound = true;
    const handleResume = () => {
      if (document.visibilityState === 'visible' && !this.isConnected() && this.listeners.size > 0) {
        this.connect(this.tripId || undefined);
      }
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleResume);
    window.addEventListener('pageshow', handleResume);
  }

  public connect(tripId?: string) {
    this.bindLifecycleListeners();
    if (tripId) {
      this.tripId = tripId;
    }

    if (this.eventSource && this.eventSource.readyState === EventSource.OPEN) {
      return;
    }

    if (this.isConnecting) return;
    this.isConnecting = true;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const token = localStorage.getItem('token') || '';
    let configuredBase = (import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL || '').trim();
    if (configuredBase && !configuredBase.endsWith('/api') && !configuredBase.endsWith('/api/')) {
      configuredBase = `${configuredBase.replace(/\/+$/, '')}/api`;
    }
    const cleanBase = (configuredBase || '/api').replace(/\/+$/, '');
    const streamUrlStr = cleanBase.startsWith('http')
      ? `${cleanBase}/realtime/stream`
      : `${window.location.origin}${cleanBase.startsWith('/') ? '' : '/'}${cleanBase}/realtime/stream`;
    const url = new URL(streamUrlStr);
    if (token) url.searchParams.set('token', token);
    if (this.tripId) url.searchParams.set('tripId', this.tripId);

    try {
      this.eventSource = new EventSource(url.toString());

      this.eventSource.onopen = () => {
        this.isConnecting = false;
        console.log('[RealtimeService] SSE connection established');
        this.emit('connected', { status: 'connected' });
      };

      const eventNames = [
        'trip:started',
        'ambulance:location_updated',
        'ambulance:route_changed',
        'ambulance:approaching_hospital',
        'ambulance:destination_reached',
        'junction:approaching',
        'junction:green_corridor_activated',
        'junction:passed',
        'junction:status_updated',
        'signal:state_changed',
        'junction:command_dispatched',
        'junction:deleted',
        'corridor:priority_updated',
        'corridor:junction_cleared',
        'trip:completed',
        'gps:disconnected',
        'gps:reconnected',
        'driver:profile_updated',
        'ambulance:route_deviation',
        'ambulance:unauthorized_destination',
        'ambulance:unexpected_stop',
        'ambulance:destination_change_requested',
        'ambulance:destination_change_approved',
        'ambulance:destination_change_rejected',
        'ambulance:driver_explanation_submitted',
        'ambulance:incident_verified',
        'ambulance:incident_escalated',
        'junction_conflict_detected',
        'junction_priority_allocated',
        'junction_reservation_updated',
        'alternative_route_calculated',
        'automatic_route_changed',
        'ambulance_queue_updated',
        'signal_command_sent',
        'hardware_signal_status_updated',
        'hardware_device_online',
        'hardware_device_offline',
        'ambulance_crossing_confirmed',
        'junction_cleared',
        'corridor:conflict_detected',
        'corridor:route_recalculated',
        'route:alternative_activated',
        'route:road_conflict_detected',
        'junction:fifo_queue_updated',
      ];

      eventNames.forEach((eventName) => {
        this.eventSource?.addEventListener(eventName, (e: MessageEvent) => {
          try {
            const parsed = JSON.parse(e.data);
            this.emit(eventName, parsed.data ?? parsed);
          } catch (err) {
            console.warn(`[RealtimeService] Error parsing event ${eventName}:`, err);
          }
        });
      });

      this.eventSource.onerror = (err) => {
        console.warn('[RealtimeService] SSE connection error, scheduling reconnect:', err);
        this.isConnecting = false;
        this.eventSource?.close();
        this.eventSource = null;
        this.emit('disconnected', { status: 'disconnected' });

        this.reconnectTimer = setTimeout(() => {
          this.connect();
        }, 5000);
      };
    } catch (err) {
      this.isConnecting = false;
      console.warn('[RealtimeService] Failed to initialize EventSource:', err);
    }
  }

  public isConnected(): boolean {
    return this.eventSource?.readyState === EventSource.OPEN;
  }

  public disconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.isConnecting = false;
  }

  public subscribe(event: string, callback: RealtimeCallback): () => void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);

    // Auto-connect if not already connected
    if (!this.eventSource) {
      this.connect();
    }

    return () => {
      this.listeners.get(event)?.delete(callback);
    };
  }

  public on(event: string, callback: RealtimeCallback): () => void {
    return this.subscribe(event, callback);
  }

  public off(event: string, callback: RealtimeCallback): void {
    this.listeners.get(event)?.delete(callback);
  }

  public unsubscribe(event: string, callback: RealtimeCallback): void {
    this.off(event, callback);
  }

  private emit(event: string, data: any) {
    const callbacks = this.listeners.get(event);
    if (callbacks) {
      callbacks.forEach((cb) => {
        try {
          cb(data);
        } catch (err) {
          console.error(`[RealtimeService] Error executing listener for ${event}:`, err);
        }
      });
    }
  }
}

export const realtimeService = new RealtimeService();
