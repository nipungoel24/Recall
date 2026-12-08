'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  AlertTriangle,
  CalendarDays,
  ChevronRight,
  Clock,
  FileText,
  FolderPlus,
  Layers,
  Mic,
  RefreshCw,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useSidebar } from '@/components/Sidebar/SidebarProvider';
import { useContexts } from '@/components/Context/hooks';
import { usePermissionCheck } from '@/hooks/usePermissionCheck';
import { meetingService } from '@/services/meetingService';
import { getDailyBriefStatus } from '@/services/dailyService';
import { MeetingMetadata } from '@/types';
import { meetingCountLabel } from '@/types/context';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/shared/PageHeader';
import { endOfLocalDay, formatMeetingTime, localDateKey, startOfLocalDay } from '@/lib/calendar';
import { routes } from '@/lib/routes';

const MAX_RECENT = 6;
const MAX_CONTEXTS = 3;

function greetingForHour(hour: number): string {
  if (hour < 5) return 'Good evening';
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

function relativeDayLabel(dateKey: string, now: Date): string {
  const today = localDateKey(now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (dateKey === today) return 'Today';
  if (dateKey === localDateKey(yesterday)) return 'Yesterday';
  return dateKey;
}

function relativeUpdatedLabel(iso: string | null | undefined, now: Date): string | null {
  if (!iso) return null;
  const updated = new Date(iso);
  if (isNaN(updated.getTime())) return null;
  const diffDays = Math.floor((now.getTime() - updated.getTime()) / 86400000);
  if (diffDays <= 0) return 'Updated today';
  if (diffDays === 1) return 'Updated yesterday';
  if (diffDays < 30) return `Updated ${diffDays} days ago`;
  return `Updated ${Math.floor(diffDays / 30)} months ago`;
}

/**
 * Home dashboard shown while the app is idle.
 *
 * Performance contract: this component makes three lightweight backend calls
 * of its own (device enumeration + today's meeting metadata + daily brief
 * status) and reuses the sidebar's already-loaded meeting list and the
 * Contexts hook. It never loads transcripts, summaries bodies, or context
 * memory — those stay lazy on their own pages.
 */
export function HomeDashboard() {
  const router = useRouter();
  const { meetings } = useSidebar();
  const contextsState = useContexts();
  const {
    isChecking: micChecking,
    hasMicrophone,
    message: micMessage,
    error: micError,
    checkPermissions,
    requestPermissions,
  } = usePermissionCheck();

  const now = new Date();
  const todayKey = localDateKey(now);

  const [todayMeetings, setTodayMeetings] = useState<MeetingMetadata[] | null>(null);
  const [todayError, setTodayError] = useState<string | null>(null);
  const [brief, setBrief] = useState<{ status: string; markdown?: string; error?: string } | null>(null);
  const [briefLoadError, setBriefLoadError] = useState<string | null>(null);

  const loadBriefStatus = useCallback(async () => {
    setBriefLoadError(null);
    try {
      const status = await getDailyBriefStatus(todayKey);
      const markdown =
        status.data && typeof status.data.markdown === 'string'
          ? status.data.markdown
          : undefined;
      setBrief({ status: status.status, markdown, error: status.error ?? undefined });
    } catch (err) {
      setBriefLoadError(err instanceof Error ? err.message : String(err));
    }
  }, [todayKey]);

  const loadToday = useCallback(async () => {
    setTodayError(null);
    setTodayMeetings(null);
    try {
      const start = startOfLocalDay(new Date());
      const end = endOfLocalDay(new Date());
      const metadata = await meetingService.getMeetingsByDateRange(start, end);
      setTodayMeetings(metadata);
    } catch (err) {
      setTodayError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    void loadToday();
  }, [loadToday]);

  // Refresh today's meetings and brief status whenever the meeting list
  // changes (e.g. right after a recording is saved and the sidebar refetches).
  const meetingsSignature = meetings.length;
  useEffect(() => {
    if (meetingsSignature > 0) {
      void loadToday();
    }
  }, [meetingsSignature, loadToday]);

  useEffect(() => {
    void loadBriefStatus();
  }, [loadBriefStatus]);

  const recentMeetings = useMemo(() => meetings.slice(0, MAX_RECENT), [meetings]);
  const recentContexts = useMemo(
    () => contextsState.contexts.slice(0, MAX_CONTEXTS),
    [contextsState.contexts],
  );
  const hasMeetings = meetings.length > 0;

  const startRecording = useCallback(() => {
    // Same mechanism as the sidebar record button: Home mounts the recording
    // hooks that listen for this event (permissions, modals, start).
    window.dispatchEvent(new CustomEvent('start-recording-from-sidebar'));
  }, []);

  const openMeeting = useCallback(
    (meetingId: string) => {
      router.push(routes.meeting(meetingId));
    },
    [router],
  );

  const briefReady = brief?.status === 'completed' && Boolean(brief.markdown);
  const briefFailed = brief?.status === 'failed' || brief?.status === 'cancelled';

  return (
    <div className="bg-background">
      <div className="max-w-6xl">
        {/* ── Hero ─────────────────────────────────────────────── */}
        <section className="overflow-hidden rounded-lg border border-border/70 bg-surface">
          <div className="flex flex-col md:flex-row md:items-center gap-6 p-6">
            <div className="flex-1 min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
                {greetingForHour(now.getHours())}
              </p>
              <h1 className="mt-1.5 text-2xl font-semibold text-foreground tracking-[-0.025em]">
                {hasMeetings ? 'What requires your attention?' : 'Start your first meeting'}
              </h1>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <Button
                variant="default"
                size="default"
                className="rounded-lg px-5"
                onClick={startRecording}
              >
                <Mic className="h-4 w-4" />
                Start Recording
              </Button>
              <Button variant="outline" size="default" className="rounded-lg" onClick={() => router.push(routes.calendar())}>
                <CalendarDays className="h-4 w-4" />
                Calendar
              </Button>
            </div>
          </div>

          {/* Microphone preflight — honest device availability, not an OS
              permission claim. "Request Access" goes through the real
              trigger_microphone_permission remediation path. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/60 bg-background/50 px-6 py-3">
            {micChecking ? (
              <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                <RefreshCw className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
                Checking microphone…
              </span>
            ) : hasMicrophone ? (
              <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground">
                <span className="h-2 w-2 rounded-full bg-success" />
                Microphone available
                <span className="text-xs text-muted-foreground">
                  System audio is optional — mic-only recording is supported.
                </span>
              </span>
            ) : (
              <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-foreground">
                <AlertTriangle className="h-4 w-4 text-warning" />
                <span className="font-medium">
                  {micError
                    ? 'Could not check devices — microphone access may be required'
                    : 'Microphone unavailable'}
                </span>
                <span className="max-w-md text-xs text-muted-foreground">
                  {micMessage ??
                    'This can mean no mic is connected, or the app has not been granted microphone access.'}
                </span>
                <Button variant="outline" size="sm" onClick={() => void checkPermissions()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  Recheck
                </Button>
                <Button variant="default" size="sm" onClick={() => void requestPermissions()}>
                  <Mic className="h-3.5 w-3.5" />
                  Request Access
                </Button>
              </span>
            )}
          </div>
        </section>

        {/* ── Main grid ────────────────────────────────────────── */}
        <div className="mt-4 grid gap-4 lg:grid-cols-3">
          {/* Left column: today + recent */}
          <div className="space-y-4 lg:col-span-2">
            {/* Today */}
            <section className="overflow-hidden rounded-lg border border-border/70 bg-surface">
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-border/60">
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Today</h2>
                <button
                  type="button"
                  onClick={() => router.push(routes.daily())}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80"
                >
                  Daily View
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>

              <div className="p-5">
                {todayMeetings === null && !todayError ? (
                  <div className="space-y-2.5">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : todayError ? (
                  <div className="flex items-center justify-between border border-border bg-muted px-4 py-3">
                    <p className="text-sm text-muted-foreground">Couldn&apos;t load today&apos;s meetings.</p>
                    <Button variant="outline" size="sm" onClick={() => void loadToday()}>
                      <RefreshCw className="h-3.5 w-3.5" />
                      Retry
                    </Button>
                  </div>
                ) : todayMeetings && todayMeetings.length > 0 ? (
                  <ul className="divide-y divide-border">
                    {todayMeetings.map((meeting) => (
                      <li key={meeting.id}>
                        <button
                          type="button"
                          onClick={() => openMeeting(meeting.id)}
                          className="group flex w-full items-center gap-3 px-2 py-2.5 text-left rounded-md hover:bg-muted transition-colors"
                        >
                          <span className="flex w-24 flex-shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-medium text-muted-foreground tabular-nums">
                            <Clock className="h-3.5 w-3.5 shrink-0" />
                            {formatMeetingTime(meeting.created_at)}
                          </span>
                          <span className="flex-1 min-w-0 truncate text-sm font-medium text-foreground group-hover:text-primary">
                            {meeting.title}
                          </span>
                          {typeof meeting.duration_seconds === 'number' &&
                            meeting.duration_seconds > 0 && (
                              <Badge variant="outline" className="flex-shrink-0">
                                {meeting.duration_seconds < 60
                                  ? `${Math.round(meeting.duration_seconds)}s`
                                  : `${Math.round(meeting.duration_seconds / 60)} min`}
                              </Badge>
                            )}
                          <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/50 group-hover:text-primary" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No meetings recorded today yet. Your next recording will show up here.
                  </p>
                )}
              </div>
            </section>

            {/* Recent */}
            <section className="overflow-hidden rounded-lg border border-border/70 bg-surface">
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-border/60">
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Recent</h2>
                {recentMeetings.length > 0 && (
                  <button
                    type="button"
                    onClick={() => router.push(routes.calendar())}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80"
                  >
                    All meetings
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>

              <div className="p-5">
                {recentMeetings.length === 0 ? (
                  <EmptyState
                    icon={<FileText className="h-8 w-8" />}
                    title="No meetings yet"
                    description="Recorded meetings will appear here for quick access."
                  />
                ) : (
                  <ul className="divide-y divide-border">
                    {recentMeetings.map((meeting) => {
                      const created = new Date(meeting.created_at ?? '');
                      const dayLabel = isNaN(created.getTime())
                        ? ''
                        : relativeDayLabel(localDateKey(created), now);
                      return (
                        <li key={meeting.id}>
                          <button
                            type="button"
                            onClick={() => openMeeting(meeting.id)}
                          className="group flex w-full items-center gap-3 px-2 py-2.5 text-left hover:bg-muted transition-colors"
                          >
                            <span className="flex-1 min-w-0 truncate text-sm font-medium text-foreground group-hover:text-primary">
                              {meeting.title}
                            </span>
                            <span className="flex-shrink-0 text-xs text-muted-foreground">
                              {dayLabel === 'Today' || dayLabel === 'Yesterday'
                                ? `${dayLabel}, ${formatMeetingTime(meeting.created_at ?? '')}`
                                : `${dayLabel}`}
                            </span>
                            <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/50 group-hover:text-primary" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </div>

          {/* Right column: brief + contexts */}
          <div className="space-y-4">
            {/* Daily Brief */}
            <section className="overflow-hidden rounded-lg border border-border/70 bg-surface">
              <div className="flex items-center gap-2 px-5 py-3.5 border-b border-border/60">
                <Sparkles className="h-3.5 w-3.5 text-primary" />
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Daily Brief</h2>
              </div>

              <div className="p-5">
                {briefLoadError ? (
                  <div className="flex items-start gap-2 border border-destructive/20 bg-destructive/5 p-3">
                    <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0 text-destructive" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">Couldn&apos;t load Daily Brief</p>
                      <p className="mt-1 text-xs text-muted-foreground">{briefLoadError}</p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        onClick={() => void loadBriefStatus()}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry
                      </Button>
                    </div>
                  </div>
                ) : briefFailed ? (
                  <div className="flex items-start gap-2 border border-destructive/20 bg-destructive/5 p-3">
                    <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0 text-destructive" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">Brief generation failed</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {brief?.error || 'The daily brief could not be generated.'}
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        onClick={() => router.push(routes.daily())}
                      >
                        Open Daily to Retry
                      </Button>
                    </div>
                  </div>
                ) : briefReady ? (
                  <div>
                    <p className="line-clamp-3 text-sm text-muted-foreground whitespace-pre-wrap">
                      {(brief?.markdown ?? '')
                        .replace(/^#{1,6}\s+/gm, '')
                        .replace(/\*\*(.+?)\*\*/g, '$1')
                        .replace(/`([^`]+)`/g, '$1')
                        .replace(/^\s*[-*]\s+/gm, '• ')
                        .replace(/\n{2,}/g, '\n')
                        .trim()}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3 w-full"
                      onClick={() => router.push(routes.daily())}
                    >
                      <Sun className="h-3.5 w-3.5" />
                      View Daily Brief
                    </Button>
                  </div>
                ) : todayMeetings === null ? (
                  todayError ? (
                    <div className="flex items-start gap-2 border border-destructive/20 bg-destructive/5 p-3">
                      <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0 text-destructive" />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground">Daily Brief unavailable</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Couldn&apos;t determine Daily Brief availability because today&apos;s meetings
                          couldn&apos;t be loaded.
                        </p>
                        <Button
                          variant="outline"
                          size="sm"
                          className="mt-2"
                          onClick={() => void loadToday()}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Retry
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <Skeleton className="h-20 w-full" />
                  )
                ) : todayMeetings.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No meetings today yet — the Daily Brief becomes available once a day has
                    meetings.
                  </p>
                ) : (
                  <div>
                    <p className="text-sm text-muted-foreground">
                      {meetingCountLabel(todayMeetings.length)} recorded today. Combine them
                      into one polished brief.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3 w-full"
                      onClick={() => router.push(routes.daily())}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Generate Daily Brief
                    </Button>
                  </div>
                )}
              </div>
            </section>

            {/* Contexts */}
            <section className="overflow-hidden rounded-lg border border-border/70 bg-surface">
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-border/60">
                <div className="flex items-center gap-2">
                  <Layers className="h-3.5 w-3.5 text-primary" />
                  <h2 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Contexts</h2>
                </div>
                {contextsState.contexts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => router.push(routes.contexts())}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:text-primary/80"
                  >
                    View contexts
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="p-5">
                {contextsState.isLoading ? (
                  <div className="space-y-2.5">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : contextsState.error ? (
                  <div className="flex items-start gap-2 border border-destructive/20 bg-destructive/5 p-3">
                    <AlertTriangle className="h-4 w-4 mt-0.5 flex-shrink-0 text-destructive" />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground">Couldn&apos;t load contexts</p>
                      <p className="mt-1 text-xs text-muted-foreground">{contextsState.error}</p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-2"
                        onClick={() => contextsState.refetch()}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Retry
                      </Button>
                    </div>
                  </div>
                ) : recentContexts.length === 0 ? (
                  <EmptyState
                    icon={<FolderPlus className="h-8 w-8" />}
                    title="No Contexts yet"
                    description="Group related meetings into a Context — like a project or client — to keep their decisions and actions together."
                    action={
                      <Button variant="outline" size="sm" onClick={() => router.push(routes.contexts())}>
                        Create a Context
                      </Button>
                    }
                  />
                ) : (
                  <ul className="divide-y divide-border">
                    {recentContexts.map((context) => (
                      <li key={context.id}>
                        <button
                          type="button"
                          onClick={() => router.push(routes.context(context.id))}
                          className="group flex w-full items-center gap-3 px-2 py-2.5 text-left hover:bg-muted transition-colors"
                        >
                          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-primary/10">
                            <Layers className="h-4 w-4 text-primary" />
                          </span>
                          <span className="flex-1 min-w-0">
                            <span className="block truncate text-sm font-medium text-foreground group-hover:text-primary">
                              {context.name}
                            </span>
                            <span className="block text-xs text-muted-foreground">
                              {meetingCountLabel(context.meetingCount)}
                              {relativeUpdatedLabel(context.updatedAt, now)
                                ? ` · ${relativeUpdatedLabel(context.updatedAt, now)}`
                                : ''}
                            </span>
                          </span>
                          <ChevronRight className="h-4 w-4 flex-shrink-0 text-muted-foreground/50 group-hover:text-primary" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
