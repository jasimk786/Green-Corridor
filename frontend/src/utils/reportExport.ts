/**
 * Shared CSV and Printable-PDF export helpers for Admin & TMC Reports.
 */

export interface AnalyticsSummary {
  totalTrips: number;
  completedTrips: number;
  activeTrips: number;
  cancelledTrips: number;
  emergencyTrips: number;
  avgTravelTimeMin: number | null;
  totalEstimatedTimeSavedMin: number | null;
  avgTimeSavedPerTripMin: number | null;
  verifiedTimeSavedSampleCount: number;
}

export interface JunctionStatItem {
  junction_id: string;
  name: string;
  status: string;
  activations: number;
  restorations: number;
  incidents: number;
}

export interface AmbulanceUsageItem {
  ambulanceNumber: string;
  totalTrips: number;
  completedTrips: number;
  emergencyTrips: number;
  totalDistanceKm: number;
}

export interface SystemAnalyticsPayload {
  summary: AnalyticsSummary;
  junctionStats: JunctionStatItem[];
  ambulanceUsage: AmbulanceUsageItem[];
  communicationFailures: {
    total: number;
    byType: Record<string, number>;
    recent: Array<{
      incidentId?: string;
      type?: string;
      severity?: string;
      source?: string;
      status?: string;
      timestamp?: string;
      description?: string;
    }>;
  };
}

export function downloadCsvReport(filenamePrefix: string, headers: string[], rows: Array<Array<string | number | null | undefined>>): void {
  const csv = [headers, ...rows]
    .map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function escapeHtml(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function openPrintablePdfReport(
  title: string,
  analytics: SystemAnalyticsPayload | null,
  trips: Array<Record<string, any>>
): boolean {
  const win = window.open('', '_blank', 'width=1024,height=768');
  if (!win) return false;

  const s = analytics?.summary;
  const tripRows = trips.slice(0, 60).map((t) => `
    <tr>
      <td>${escapeHtml(t.tripId || t.id || '—')}</td>
      <td>${escapeHtml(t.ambulanceNumber || t.driver?.ambulanceNumber || '—')}</td>
      <td>${escapeHtml(t.driverName || t.driver?.name || '—')}</td>
      <td>${escapeHtml(t.hospitalName || '—')}</td>
      <td>${escapeHtml(t.status || '—')}</td>
      <td>${escapeHtml(t.startedAt ? new Date(t.startedAt).toLocaleString() : '—')}</td>
    </tr>
  `).join('');

  const junctionRows = (analytics?.junctionStats || []).map((j) => `
    <tr>
      <td>${escapeHtml(j.junction_id)}</td>
      <td>${escapeHtml(j.name)}</td>
      <td>${escapeHtml(j.status)}</td>
      <td>${j.activations}</td>
      <td>${j.restorations}</td>
      <td>${j.incidents}</td>
    </tr>
  `).join('');

  const html = `<!doctype html>
  <html>
    <head>
      <meta charset="utf-8" />
      <title>${escapeHtml(title)}</title>
      <style>
        body { font-family: Arial, sans-serif; color: #0f172a; margin: 28px; font-size: 12px; }
        h1 { font-size: 20px; margin-bottom: 4px; color: #065f46; }
        .meta { color: #475569; margin-bottom: 18px; font-size: 11px; }
        .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 20px; }
        .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px; }
        .card .val { font-size: 18px; font-weight: bold; }
        .card .lbl { color: #64748b; font-size: 11px; margin-top: 2px; }
        h2 { font-size: 14px; margin: 18px 0 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 11px; }
        th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
        th { background: #f1f5f9; }
      </style>
    </head>
    <body>
      <h1>${escapeHtml(title)}</h1>
      <div class="meta">Generated on ${escapeHtml(new Date().toLocaleString())} · PulseCorridorex Smart Ambulance Traffic System</div>
      <div class="grid">
        <div class="card"><div class="val">${s?.totalTrips ?? trips.length}</div><div class="lbl">Total Trips</div></div>
        <div class="card"><div class="val">${s?.avgTravelTimeMin !== null && s?.avgTravelTimeMin !== undefined ? `${s.avgTravelTimeMin} min` : '—'}</div><div class="lbl">Avg Travel Time</div></div>
        <div class="card"><div class="val">${s?.totalEstimatedTimeSavedMin !== null && s?.totalEstimatedTimeSavedMin !== undefined ? `${s.totalEstimatedTimeSavedMin} min` : '—'}</div><div class="lbl">Est. Time Saved (${s?.verifiedTimeSavedSampleCount ?? 0} verified trips)</div></div>
        <div class="card"><div class="val">${analytics?.communicationFailures?.total ?? 0}</div><div class="lbl">Comm / Health Incidents</div></div>
      </div>
      <h2>Junction-Wise Signal Activations</h2>
      <table>
        <thead><tr><th>ID</th><th>Junction</th><th>Status</th><th>Activations</th><th>Restorations</th><th>Incidents</th></tr></thead>
        <tbody>${junctionRows || '<tr><td colspan="6">No junction telemetry recorded</td></tr>'}</tbody>
      </table>
      <h2>Recent Emergency Journeys (Latest 60)</h2>
      <table>
        <thead><tr><th>Trip ID</th><th>Ambulance</th><th>Driver</th><th>Hospital</th><th>Status</th><th>Started</th></tr></thead>
        <tbody>${tripRows || '<tr><td colspan="6">No journeys recorded</td></tr>'}</tbody>
      </table>
      <script>window.onload = function() { window.print(); };</script>
    </body>
  </html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

