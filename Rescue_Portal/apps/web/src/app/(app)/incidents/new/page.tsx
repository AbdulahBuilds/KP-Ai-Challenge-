'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Activity, ArrowUp, Car, ClipboardList, HeartPulse, Loader2, MapPin, RefreshCw, Sparkles, Wind } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { getCurrentLocation, isValidCoordinate, type CapturedLocation } from '@/lib/geolocation';
import { useAuth } from '@/lib/auth-context';
import { PERMISSIONS } from '@/lib/constants';
import { cn, hasPermission } from '@/lib/utils';
import { ErrorBox } from '@/components/ui';
import { VoiceInput } from '@/components/voice-input';
import type { StructuredIncidentNarrative } from '@/lib/types';

type IntakeStep = 'intake' | 'confirm';

const QUICK_PROMPTS = [
  {
    label: 'Road accident',
    icon: Car,
    text: '32-year-old male named Ahmed from a road traffic accident. Chest pain, fractured right leg, active bleeding, barely conscious. Oxygen and bandage applied. Needs ventilator, CT scan, and orthopaedic surgeon. Location: near Peshawar Mor.',
  },
  {
    label: 'Chest pain / Cardiac',
    icon: HeartPulse,
    text: '58-year-old male with severe crushing chest pain radiating to left arm, sweating, BP 90/60, pulse 112. Aspirin given. Needs ECG, cardiac troponin, and CCU / cardiologist.',
  },
  {
    label: 'Respiratory distress',
    icon: Wind,
    text: '45-year-old female with acute shortness of breath, SpO2 84%, wheezing and cyanosis. High-flow oxygen started. Needs nebulizer, ABG, and ICU / pulmonology.',
  },
  {
    label: 'Fall / Head trauma',
    icon: Activity,
    text: '24-year-old male fell from second floor, brief loss of consciousness, scalp laceration, GCS 12. Cervical collar applied. Needs urgent head CT and neurosurgery.',
  },
] as const;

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

  const formRef = useRef<HTMLFormElement | null>(null);

  async function submitIncident() {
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

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void submitIncident();
  }

  if (user && !hasPermission(user, PERMISSIONS.INCIDENT_CREATE)) {
    return <ErrorBox message="You do not have permission to create emergency cases." />;
  }

  const canSend = Boolean(narrative.trim()) && !submitting && !voiceListening;

  const locationPill = (
    <button
      type="button"
      onClick={() => {
        void locate();
      }}
      disabled={locating}
      title={location ? 'Click to refresh GPS location' : 'Capture device GPS location'}
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition disabled:opacity-60',
        location
          ? 'border-emerald-200/80 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100/70'
          : 'border-amber-200 bg-amber-50/80 text-amber-800 hover:bg-amber-100/80',
      )}
    >
      {locating ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
      ) : (
        <MapPin className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="truncate">
        {locating
          ? 'Locating…'
          : location
            ? `${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)}${location.accuracyMeters === null ? '' : ` (±${Math.round(location.accuracyMeters)}m)`}`
            : 'Enable location'}
      </span>
      {location && !locating ? <RefreshCw className="h-3 w-3 shrink-0 opacity-60" /> : null}
    </button>
  );

  const sendButton = (
    <button
      type="submit"
      disabled={!canSend}
      title={voiceListening ? 'Finish voice recording first' : 'Create emergency case'}
      aria-label="Create emergency case"
      className={cn(
        'inline-flex h-9 w-9 items-center justify-center rounded-full transition-all',
        canSend
          ? 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 active:scale-95'
          : 'cursor-not-allowed bg-slate-200 text-slate-400',
      )}
    >
      {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-[18px] w-[18px]" />}
    </button>
  );

  return (
    <div className="mx-auto flex min-h-[calc(100vh-8.5rem)] max-w-3xl flex-col justify-center py-4 sm:py-8">
      <div className="mb-7 text-center">
        <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary shadow-sm ring-1 ring-primary/15">
          <Sparkles className="h-5 w-5" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
          What&apos;s the emergency?
        </h1>
        <p className="mx-auto mt-2 max-w-xl text-sm text-muted-foreground">
          Describe the patient once, by typing or voice. AI extracts the clinical fields, matches the nearest suitable hospital, and sends the alert.
        </p>
      </div>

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

      <form ref={formRef} onSubmit={onSubmit} className="w-full">
        <VoiceInput
          variant="chatgpt"
          label="Patient details"
          value={narrative}
          onChange={setNarrative}
          language={voiceLanguage}
          rows={3}
          required
          placeholder="Describe patient name, age, symptoms, injury, vitals, treatment given, equipment needed, and landmark…"
          footerLeft={locationPill}
          footerRight={sendButton}
          onSubmitShortcut={() => {
            if (canSend) void submitIncident();
          }}
          onCaptureComplete={() =>
            setVoiceNotice('Transcript refined with Groq Whisper — review before sending.')
          }
          onListeningChange={setVoiceListening}
        />

        {voiceNotice && !voiceListening ? (
          <p className="mt-2.5 text-center text-xs font-medium text-emerald-700">{voiceNotice}</p>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          {QUICK_PROMPTS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                disabled={voiceListening || submitting}
                onClick={() => {
                  setNarrative((prev) => (prev.trim() ? `${prev.trim()}\n${item.text}` : item.text));
                  setError('');
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/90 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-600 shadow-xs transition hover:border-primary/40 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50"
              >
                <Icon className="h-3.5 w-3.5 text-primary" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex justify-center">
          <Link
            href="/incidents"
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:border-primary/40 hover:bg-slate-50 hover:text-slate-900"
          >
            <ClipboardList className="h-3.5 w-3.5 text-primary" />
            View Emergency Cases
          </Link>
        </div>

        <p className="mt-5 text-center text-[11px] text-muted-foreground">
          Press <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10px] text-slate-600">Enter</kbd> to send ·{' '}
          <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10px] text-slate-600">Shift + Enter</kbd> for new line · Always verify voice transcripts.
        </p>
      </form>
    </div>
  );
}
