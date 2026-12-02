import React, { useEffect, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { Lead } from '../types';
import { apiRequest } from '../lib/api';
import { getWorkspaceAccessToken, googleSignInWithWorkspace } from '../lib/firebase';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GoogleSignInButton } from '../components/GoogleSignInButton';

interface MeetingsPageProps {
  leads: Lead[];
  onMeetingsChanged: () => void;
}

interface GoogleCalendarEvent {
  id: string;
  title: string;
  description: string;
  htmlLink: string;
  start: string;
  end: string;
  attendees: string[];
}

interface LocalMeeting {
  id: string;
  lead_id: string | null;
  business_name?: string;
  title: string;
  attendee_email: string;
  start_time: string;
  end_time: string;
  google_event_id: string;
  meeting_link: string;
  notes: string;
}

export const MeetingsPage: React.FC<MeetingsPageProps> = ({ leads, onMeetingsChanged }) => {
  const [connected, setConnected] = useState(() => Boolean(getWorkspaceAccessToken()));
  const [googleEvents, setGoogleEvents] = useState<GoogleCalendarEvent[]>([]);
  const [localMeetings, setLocalMeetings] = useState<LocalMeeting[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // New meeting form
  const [leadId, setLeadId] = useState('');
  const [title, setTitle] = useState('');
  const [attendeeEmail, setAttendeeEmail] = useState('');
  const [startTime, setStartTime] = useState(() => {
    const d = new Date(Date.now() + 86400000);
    d.setMinutes(0, 0, 0);
    return d.toISOString().slice(0, 16);
  });
  const [endTime, setEndTime] = useState(() => {
    const d = new Date(Date.now() + 86400000 + 30 * 60000);
    d.setMinutes(30, 0, 0);
    return d.toISOString().slice(0, 16);
  });
  const [notes, setNotes] = useState('');
  const [syncToGoogle, setSyncToGoogle] = useState(true);

  const [confirmCreate, setConfirmCreate] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<LocalMeeting | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCalendar = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{
        connected: boolean;
        googleEvents: GoogleCalendarEvent[];
        localMeetings: LocalMeeting[];
      }>('/api/integrations/calendar', { includeGoogleToken: true });
      setConnected(res.connected);
      setGoogleEvents(res.googleEvents || []);
      setLocalMeetings(res.localMeetings || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load calendar schedule.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCalendar();
  }, []);

  const handleSelectLead = (id: string) => {
    setLeadId(id);
    const found = leads.find((l) => l.id === id);
    if (found) {
      setTitle(`Discovery Call — ${found.business_name}`);
      setAttendeeEmail(found.email || '');
    }
  };

  const handleConnectGoogle = async () => {
    setError('');
    try {
      const { idToken } = await googleSignInWithWorkspace();
      await apiRequest('/api/auth/google', { method: 'POST', body: { idToken } });
      setConnected(true);
      setNotice('Google Calendar connected. Live events loaded.');
      await loadCalendar();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Calendar sign-in was cancelled.');
    }
  };

  const handleRequestCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !startTime || !endTime) {
      setError('Meeting title, start time, and end time are required.');
      return;
    }
    setError('');
    setConfirmCreate(true);
  };

  const handleConfirmedCreate = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await apiRequest<{ id: string; googleEventId: string; meetingLink: string }>(
        '/api/integrations/calendar/events',
        {
          method: 'POST',
          includeGoogleToken: true,
          body: {
            title: title.trim(),
            leadId: leadId || undefined,
            attendeeEmail: attendeeEmail.trim(),
            startTime,
            endTime,
            notes,
            syncToGoogle: connected && syncToGoogle,
          },
        }
      );
      setConfirmCreate(false);
      setTitle('');
      setNotes('');
      setNotice(
        res.googleEventId
          ? 'Meeting scheduled in LeadPilot CRM and synced to your Google Calendar.'
          : 'Meeting saved in LeadPilot CRM.'
      );
      await loadCalendar();
      onMeetingsChanged();
    } catch (err) {
      setConfirmCreate(false);
      setError(err instanceof Error ? err.message : 'Could not schedule meeting.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmedDelete = async () => {
    if (!confirmDelete) return;
    setBusy(true);
    try {
      await apiRequest(`/api/integrations/calendar/events/${confirmDelete.id}`, {
        method: 'DELETE',
        includeGoogleToken: true,
      });
      setConfirmDelete(null);
      setNotice('Meeting cancelled and removed.');
      await loadCalendar();
      onMeetingsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cancel meeting.');
    } finally {
      setBusy(false);
    }
  };

  const formatDateTime = (iso: string) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Meetings & Google Calendar
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Schedule discovery calls linked to your CRM leads and sync directly with Google Calendar after confirmation.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadCalendar}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0D1528] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync
          </button>
          {!connected && (
            <GoogleSignInButton label="Connect Google Calendar" onClick={handleConnectGoogle} />
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Schedule Form */}
        <form
          onSubmit={handleRequestCreate}
          className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-3.5 h-fit"
        >
          <div className="flex items-center gap-2">
            <Plus className="h-4 w-4 text-violet-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Schedule Prospect Meeting
            </h3>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Link to Lead (Optional)
            </label>
            <select
              value={leadId}
              onChange={(e) => handleSelectLead(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              <option value="">Standalone meeting</option>
              {leads.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.business_name} ({l.city || l.country})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Meeting Title *
            </label>
            <input
              required
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. 15-Min Website & Social Audit Review"
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Attendee Email
            </label>
            <input
              type="email"
              value={attendeeEmail}
              onChange={(e) => setAttendeeEmail(e.target.value)}
              placeholder="prospect@business.co.uk"
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Start Time *
              </label>
              <input
                required
                type="datetime-local"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-2.5 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                End Time *
              </label>
              <input
                required
                type="datetime-local"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-2.5 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Agenda / Notes
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Key audit points to review during the call..."
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={syncToGoogle}
              disabled={!connected}
              onChange={(e) => setSyncToGoogle(e.target.checked)}
              className="rounded border-slate-300 text-violet-600"
            />
            <span>
              {connected
                ? 'Also create event on my primary Google Calendar'
                : 'Connect Google Calendar above to enable automatic event sync'}
            </span>
          </label>

          <button
            type="submit"
            className="w-full rounded-lg bg-violet-600 hover:bg-violet-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors"
          >
            Review & Schedule Meeting
          </button>
        </form>

        {/* Right: CRM Meetings & Live Google Calendar Feed */}
        <div className="lg:col-span-7 space-y-5">
          <section className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Scheduled CRM Meetings ({localMeetings.length})
            </h3>
            {localMeetings.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No discovery calls booked yet. Use the form on the left to schedule a meeting and automatically advance the lead to Meeting Booked.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-[#16213B] text-xs">
                {localMeetings.map((m) => (
                  <li key={m.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-semibold text-slate-900 dark:text-white">{m.title}</p>
                      <p className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5 tabular-nums">
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>
                          {formatDateTime(m.start_time)} – {formatDateTime(m.end_time)}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {m.business_name ? `Lead: ${m.business_name}` : 'General'}
                        {m.attendee_email ? ` · ${m.attendee_email}` : ''}
                        {m.google_event_id ? ' · Synced to Google Calendar' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {m.meeting_link && (
                        <a
                          href={m.meeting_link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-violet-600 dark:text-violet-400 hover:underline"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(m)}
                        aria-label={`Cancel ${m.title}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-violet-500" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Upcoming Google Calendar Events
                </h3>
              </div>
              <span
                className={`text-xs font-medium ${
                  connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                }`}
              >
                {connected ? 'Connected' : 'Not Connected'}
              </span>
            </div>

            {!connected ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sign in with Google to display your upcoming primary calendar events alongside CRM bookings.
              </p>
            ) : googleEvents.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No upcoming events found on your primary Google Calendar.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-[#16213B] text-xs">
                {googleEvents.map((ev) => (
                  <li key={ev.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-white truncate">{ev.title}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatDateTime(ev.start)}
                        {ev.attendees.length > 0 ? ` · ${ev.attendees.join(', ')}` : ''}
                      </p>
                    </div>
                    {ev.htmlLink && (
                      <a
                        href={ev.htmlLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-violet-600 dark:text-violet-400 hover:underline shrink-0"
                      >
                        Calendar <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={confirmCreate}
        title="Confirm Meeting Booking"
        description={
          connected && syncToGoogle
            ? 'Schedule this meeting in LeadPilot CRM and create a real event on your Google Calendar?'
            : 'Save this discovery call in your LeadPilot CRM schedule?'
        }
        details={[
          `Title: ${title}`,
          `When: ${formatDateTime(startTime)} – ${formatDateTime(endTime)}`,
          attendeeEmail ? `Attendee: ${attendeeEmail}` : 'Attendee: None specified',
        ]}
        confirmLabel="Schedule Meeting"
        busy={busy}
        onConfirm={handleConfirmedCreate}
        onCancel={() => setConfirmCreate(false)}
      />

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Cancel Scheduled Meeting"
        description={`Remove "${confirmDelete?.title}" from LeadPilot${
          confirmDelete?.google_event_id ? ' and delete the linked Google Calendar event' : ''
        }?`}
        confirmLabel="Cancel Meeting"
        danger
        busy={busy}
        onConfirm={handleConfirmedDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
};
