'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  User,
  X,
} from 'lucide-react';
import { api, queryString } from '@/lib/api';
import type { IncidentSummary, Paginated } from '@/lib/types';
import { Badge, EmptyState, ErrorBox, Loading, PageHeader } from '@/components/ui';
import { PERMISSIONS } from '@/lib/constants';
import { cn, formatDate, hasPermission, relativeTime, titleCase } from '@/lib/utils';
import { useAuth } from '@/lib/auth-context';

function cleanTitle(title: string, caseNumber: string): string {
  const prefix = `${caseNumber} - `;
  const stripped = title.startsWith(prefix) ? title.slice(prefix.length) : title;
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

export default function IncidentsPage() {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  const query = useQuery({
    queryKey: ['incidents', page, search],
    queryFn: () => api<Paginated<IncidentSummary>>(`/incidents${queryString({ page, pageSize: 15, search })}`),
  });

  const data = query.data;
  const rows = data?.data ?? [];
  const highPriorityCount = rows.filter((r) => r.severity === 'CRITICAL' || r.severity === 'HIGH').length;
  const assignedCount = rows.filter((r) => Boolean(r.destinationHospitalName)).length;
  const awaitingCount = rows.length - assignedCount;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Rescue emergency cases"
        title="Emergency cases"
        description="Monitor incoming cases, review hospital recommendations, and track pre-arrival alerts."
        actions={
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => query.refetch()}
              disabled={query.isFetching}
              className="btn-secondary"
              title="Refresh cases"
            >
              <RefreshCw className={cn('h-4 w-4', query.isFetching && 'animate-spin')} />
              Refresh
            </button>
            {hasPermission(user, PERMISSIONS.INCIDENT_CREATE) ? (
              <Link href="/incidents/new" className="btn-primary shadow-sm">
                <Plus className="h-4 w-4" /> New emergency
              </Link>
            ) : null}
          </div>
        }
      />

      {data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="card-surface flex items-center justify-between p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Total cases</p>
              <p className="mt-1 text-2xl font-bold text-slate-900">{data.meta.total}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Activity className="h-5 w-5" />
            </div>
          </div>
          <div className="card-surface flex items-center justify-between p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Critical / High</p>
              <p className="mt-1 text-2xl font-bold text-orange-700">{highPriorityCount}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
              <AlertTriangle className="h-5 w-5" />
            </div>
          </div>
          <div className="card-surface flex items-center justify-between p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Hospital assigned</p>
              <p className="mt-1 text-2xl font-bold text-emerald-700">{assignedCount}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <Building2 className="h-5 w-5" />
            </div>
          </div>
          <div className="card-surface flex items-center justify-between p-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Awaiting hospital</p>
              <p className="mt-1 text-2xl font-bold text-amber-700">{awaitingCount}</p>
            </div>
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Clock className="h-5 w-5" />
            </div>
          </div>
        </div>
      ) : null}

      <form
        className="card-surface flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          query.refetch();
        }}
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            className="input-base pl-10 pr-9"
            placeholder="Search by case number, title, location, patient, or symptoms…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search ? (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setPage(1);
              }}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
        <button type="submit" className="btn-secondary px-5">Search</button>
      </form>

      {query.isLoading ? <Loading label="Loading emergency cases…" /> : null}
      {query.error ? <ErrorBox message={(query.error as Error).message} onRetry={() => query.refetch()} /> : null}

      {data ? (
        <div className="card-surface overflow-hidden">
          <div className="overflow-x-auto">
            <table className="table-base min-w-[900px]">
              <thead>
                <tr className="bg-slate-50/80">
                  <th>Case &amp; Patient</th>
                  <th>Emergency</th>
                  <th>Location</th>
                  <th>Destination</th>
                  <th>Received</th>
                  <th className="w-24 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.data.map((incident) => (
                  <tr key={incident.id} className="group transition-colors hover:bg-slate-50/80">
                    <td className="align-top">
                      <Link
                        href={`/incidents/${incident.id}`}
                        className="inline-flex items-center rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary transition group-hover:bg-primary group-hover:text-white"
                      >
                        {incident.caseNumber}
                      </Link>
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-600">
                        <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="truncate">
                          {incident.patient?.patientName || 'Unidentified'}
                          {incident.patient?.age != null ? ` · ${incident.patient.age}y` : ''}
                        </span>
                      </p>
                    </td>
                    <td className="align-top">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge value={incident.severity} />
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {titleCase(incident.emergencyType)}
                        </span>
                      </div>
                      <Link
                        href={`/incidents/${incident.id}`}
                        className="mt-1.5 block max-w-sm truncate text-sm font-semibold text-slate-900 hover:text-primary"
                      >
                        {cleanTitle(incident.title, incident.caseNumber)}
                      </Link>
                      {incident.patient?.suspectedCondition ? (
                        <p className="mt-0.5 max-w-sm truncate text-xs text-muted-foreground">
                          {incident.patient.suspectedCondition}
                        </p>
                      ) : null}
                    </td>
                    <td className="max-w-[220px] align-top text-xs text-slate-600">
                      <p className="flex items-start gap-1.5 font-medium text-slate-700">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                        <span className="truncate">{incident.address ?? 'GPS captured'}</span>
                      </p>
                      <p className="mt-1 pl-5 font-mono text-[10px] text-slate-400">
                        {incident.latitude.toFixed(5)}, {incident.longitude.toFixed(5)}
                      </p>
                    </td>
                    <td className="max-w-[210px] align-top text-xs">
                      {incident.destinationHospitalName ? (
                        <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 ring-1 ring-inset ring-emerald-200">
                          <Building2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          <span className="truncate">{incident.destinationHospitalName}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-200">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                          Awaiting selection
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap align-top text-xs">
                      <p className="font-medium text-slate-800">{relativeTime(incident.receivedAt)}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{formatDate(incident.receivedAt)}</p>
                    </td>
                    <td className="whitespace-nowrap text-right align-middle">
                      <Link
                        href={`/incidents/${incident.id}`}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-primary/40 hover:text-primary"
                      >
                        Open <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.data.length === 0 ? (
            <EmptyState
              title={search ? 'No cases match this search' : 'No emergency cases yet'}
              description={search ? 'Try a different search term.' : 'Create a new emergency case to start the workflow.'}
              action={
                !search && hasPermission(user, PERMISSIONS.INCIDENT_CREATE) ? (
                  <Link href="/incidents/new" className="btn-primary"><Plus className="h-4 w-4" /> New emergency</Link>
                ) : null
              }
            />
          ) : null}
          <div className="flex flex-col items-center justify-between gap-3 border-t bg-slate-50/50 px-4 py-3 text-xs text-muted-foreground sm:flex-row">
            <span>{data.meta.total} case{data.meta.total === 1 ? '' : 's'} · page {data.meta.page} of {Math.max(1, data.meta.totalPages)}</span>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-secondary h-8 px-3" disabled={!data.meta.hasPrevious} onClick={() => setPage((v) => v - 1)}>
                <ChevronLeft className="h-3.5 w-3.5" /> Previous
              </button>
              <button type="button" className="btn-secondary h-8 px-3" disabled={!data.meta.hasNext} onClick={() => setPage((v) => v + 1)}>
                Next <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
