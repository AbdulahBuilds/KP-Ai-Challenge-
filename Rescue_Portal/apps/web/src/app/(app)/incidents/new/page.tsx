'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, Crosshair, Loader2, MapPin, Save, Sparkles } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { getCurrentLocation, isValidCoordinate, type CapturedLocation } from '@/lib/geolocation';
import { useAuth } from '@/lib/auth-context';
import { PERMISSIONS } from '@/lib/constants';
import { hasPermission } from '@/lib/utils';
import { ErrorBox, PageHeader } from '@/components/ui';
import { VoiceInput } from '@/components/voice-input';
import type { StructuredIncidentNarrative } from '@/lib/types';

type IntakeStep = 'intake' | 'confirm';

export default function NewIncidentPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [step, setStep] = useState<IntakeStep>('intake');
  const [structuring, setStructuring] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [voiceListening, setVoiceListening] = useState(false);
  const [narrative, setNarrative] = useState('');
  const [structured, setStructured] = useState<StructuredIncidentNarrative | null>(null);
  const [patientName, setPatientName] = useState('');
  const [age, setAge] = useState('');
  const [address, setAddress] = useState('');
  const [injuries, setInjuries] = useState('');
  const [requiredCapabilities, setRequiredCapabilities] = useState<string[]>([]);
  const [detailsConfirmed, setDetailsConfirmed] = useState(false);
  const [location, setLocation] = useState<CapturedLocation | null>(null);
  const [locationError, setLocationError] = useState('');
  const [locating, setLocating] = useState(false);

  const voiceLanguage = useMemo(
    () => (typeof navigator !== 'undefined' ? navigator.language || 'en-US' : 'en-US'),
    [],
  );
  const narrativeLanguage = useMemo(() => {
    const code = voiceLanguage.split('-')[0];
    return code === 'ur' || code === 'ps' ? code : 'en';
  }, [voiceLanguage]);

  const locate = useCallback(async () => {
    setLocating(true);
    setLocationError('');
    try {
      const position = await getCurrentLocation();
      if (!isValidCoordinate(position.latitude, position.longitude)) {
        throw new Error('The browser returned an invalid location. Please try again.');
      }
      setLocation(position);
    } catch (err) {
      setLocation(null);
      setLocationError(
        err instanceof Error
          ? err.message
          : 'Unable to retrieve location. Check browser permission and try again.',
      );
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    void locate();
  }, [locate]);

  async function reviewDetails() {
    setError('');
    if (!narrative.trim()) {
      setError('Enter or dictate the patient and emergency details before continuing.');
      return;
    }
    if (!location || !isValidCoordinate(location.latitude, location.longitude)) {
      setError('Patient location is required. Allow location access and capture the location before continuing.');
      return;
    }

    setStructuring(true);
    try {
      const result = await api<StructuredIncidentNarrative>('/incidents/structure-narrative', {
        method: 'POST',
        body: JSON.stringify({ transcript: narrative.trim(), language: narrativeLanguage }),
      });
      setStructured(result);
      setPatientName(result.patientName ?? '');
      setAge(result.age === null ? '' : String(result.age));
      setAddress(result.address ?? '');
      setInjuries(result.injuries || result.symptoms || result.suspectedCondition || '');
      setRequiredCapabilities([...new Set(result.capabilities ?? [])]);
      setDetailsConfirmed(false);
      setStep('confirm');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to organize the patient details. Please try again.');
    } finally {
      setStructuring(false);
    }
  }

  async function createIncident() {
    setError('');
    if (!location || !isValidCoordinate(location.latitude, location.longitude)) {
      setError('Patient location is required. Return to emergency details and capture it again.');
      return;
    }
    if (!address.trim() || !injuries.trim()) {
      setError('Add the patient address and injury or symptom details before confirming.');
      return;
    }
    if (age && (!Number.isInteger(Number(age)) || Number(age) < 0 || Number(age) > 130)) {
      setError('Enter a valid age from 0 to 130, or leave it blank if unknown.');
      return;
    }
    if (!detailsConfirmed) {
      setError('Confirm that the patient information has been reviewed before creating the case.');
      return;
    }
    setSubmitting(true);
    try {
      const incident = await api<{ id: string }>('/incidents', {
        method: 'POST',
        body: JSON.stringify({
          narrative: narrative.trim(),
          language: narrativeLanguage,
          latitude: location.latitude,
          longitude: location.longitude,
          address: address.trim(),
          emergencyType: structured?.emergencyType ?? undefined,
          severity: structured?.severity ?? undefined,
          requiredCapabilities,
          patient: {
            patientName: patientName.trim() || undefined,
            age: age ? Number(age) : undefined,
            gender: structured?.gender ?? undefined,
            injuries: injuries.trim(),
            symptoms: injuries.trim(),
            suspectedCondition: structured?.suspectedCondition || undefined,
            treatmentProvided: structured?.treatmentProvided || undefined,
            notes: structured?.notes || undefined,
          },
        }),
      });
      router.push(`/incidents/${incident.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create the emergency case.');
    } finally {
      setSubmitting(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 'intake') void reviewDetails();
    else void createIncident();
  }

  if (user && !hasPermission(user, PERMISSIONS.INCIDENT_CREATE)) {
    return <ErrorBox message="You do not have permission to create emergency cases." />;
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow={step === 'intake' ? 'Emergency intake · 1 of 2' : 'Patient confirmation · 2 of 2'}
        title={step === 'intake' ? 'New emergency case' : 'Confirm patient details'}
        description={step === 'intake'
          ? 'Describe the emergency and capture the patient location.'
          : 'Check and correct the extracted information before creating the case.'}
      />

      <div className="mb-5 grid grid-cols-2 gap-2" aria-label="Emergency intake progress">
        <div className={`flex items-center gap-2 border-b-2 px-2 pb-3 text-sm font-semibold ${step === 'intake' ? 'border-primary text-primary' : 'border-emerald-500 text-emerald-700'}`}>
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-current/10 text-xs">{step === 'intake' ? '1' : <Check className="h-3.5 w-3.5" />}</span>
          Emergency details
        </div>
        <div className={`flex items-center gap-2 border-b-2 px-2 pb-3 text-sm font-semibold ${step === 'confirm' ? 'border-primary text-primary' : 'border-slate-200 text-muted-foreground'}`}>
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-xs">2</span>
          Confirm patient
        </div>
      </div>

      {locationError ? <div className="mb-4"><ErrorBox message={locationError} /></div> : null}
      {error ? <div className="mb-4"><ErrorBox message={error} /></div> : null}

      <form onSubmit={onSubmit} className="card-surface overflow-hidden">
        {step === 'intake' ? (
          <>
            <div className="border-b bg-white px-5 py-5 sm:px-7">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-slate-900">What is happening?</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Include what is known about the patient and their condition.</p>
                </div>
                <span className="hidden shrink-0 items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[11px] font-semibold text-primary sm:inline-flex">
                  <Sparkles className="h-3.5 w-3.5" /> AI-assisted intake
                </span>
              </div>
              <VoiceInput
                label="Patient and emergency details"
                value={narrative}
                onChange={setNarrative}
                language={voiceLanguage}
                rows={7}
                required
                placeholder="Example: Ahmed, 32, was in a road accident near Peshawar Morris Jirga. He has chest pain, a fractured leg and is barely conscious."
                onListeningChange={setVoiceListening}
              />
            </div>

            <div className="flex flex-col gap-4 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <div className="min-w-0 text-sm">
                <div className="flex items-center gap-2 font-semibold text-slate-800"><MapPin className="h-4 w-4 text-primary" />Patient location</div>
                {location ? (
                  <p className="mt-1 text-xs text-emerald-700">
                    Captured {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}
                    {location.accuracyMeters === null ? '' : ` · ±${Math.round(location.accuracyMeters)} m`}
                  </p>
                ) : <p className="mt-1 text-xs text-amber-700">Allow location access to find nearby hospitals.</p>}
                <button type="button" className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-primary disabled:opacity-50" onClick={() => { void locate(); }} disabled={locating}>
                  {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Crosshair className="h-3.5 w-3.5" />}
                  {locating ? 'Locating…' : location ? 'Update location' : 'Use my location'}
                </button>
              </div>
              <button type="submit" className="btn-primary w-full sm:w-auto" disabled={structuring || voiceListening}>
                {structuring ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                {structuring ? 'Preparing details…' : 'Review patient details'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="border-b bg-white px-5 py-5 sm:px-7">
              <div className="mb-5 flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700"><Check className="h-5 w-5" /></div>
                <div>
                  <h2 className="font-semibold text-slate-900">Verify the information we captured</h2>
                  <p className="mt-1 text-sm text-muted-foreground">Edit anything that is missing or incorrect. Unknown name or age can be left blank.</p>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label>
                  <span className="label-base">Patient name</span>
                  <input className="input-base" value={patientName} onChange={(event) => setPatientName(event.target.value)} maxLength={120} placeholder="Unknown" />
                </label>
                <label>
                  <span className="label-base">Patient age</span>
                  <input className="input-base" type="number" min="0" max="130" step="1" value={age} onChange={(event) => setAge(event.target.value)} placeholder="Unknown" />
                </label>
                <label className="sm:col-span-2">
                  <span className="label-base">Patient address or landmark</span>
                  <input className="input-base" value={address} onChange={(event) => setAddress(event.target.value)} maxLength={300} required placeholder="Street, area, village or nearby landmark" />
                </label>
                <label className="sm:col-span-2">
                  <span className="label-base">Injury or symptom details</span>
                  <textarea className="min-h-28 w-full rounded-md border border-input bg-white px-3 py-2 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/15" value={injuries} onChange={(event) => setInjuries(event.target.value)} maxLength={2000} required placeholder="Describe the injury, symptoms, and current condition" />
                </label>
              </div>
            </div>

            <div className="flex flex-col gap-3 bg-slate-50/70 px-5 py-4 sm:px-7">
              <label className="flex items-start gap-2.5 text-sm text-slate-700">
                <input className="mt-0.5 h-4 w-4 accent-emerald-700" type="checkbox" checked={detailsConfirmed} onChange={(event) => setDetailsConfirmed(event.target.checked)} />
                <span>I have reviewed the patient name, age, address, and injury details.</span>
              </label>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
                <button type="button" className="btn-secondary" onClick={() => { setStep('intake'); setError(''); }}>
                  <ArrowLeft className="h-4 w-4" /> Back to emergency details
                </button>
                <button type="submit" className="btn-primary" disabled={submitting || !detailsConfirmed}>
                  {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  {submitting ? 'Creating case…' : 'Confirm and create case'}
                </button>
              </div>
            </div>
          </>
        )}
      </form>
    </div>
  );
}
