'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Crosshair, Loader2, Save, Sparkles } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import {
  getCurrentLocation,
  isValidCoordinate,
  type CapturedLocation,
} from '@/lib/geolocation';
import { useAuth } from '@/lib/auth-context';
import { PERMISSIONS } from '@/lib/constants';
import { hasPermission } from '@/lib/utils';
import { ErrorBox, PageHeader } from '@/components/ui';
import { VoiceInput } from '@/components/voice-input';

export default function NewIncidentPage() {
  const router = useRouter();
  const { user } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [voiceNotice, setVoiceNotice] = useState('');
  const [voiceListening, setVoiceListening] = useState(false);
  const [narrative, setNarrative] = useState('');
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

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError('');
    if (!narrative.trim()) {
      setError('Explain the patient details in the text box or dictate them with the microphone.');
      return;
    }
    if (!location || !isValidCoordinate(location.latitude, location.longitude)) {
      setError('Patient location is required. Allow location access and use the location button.');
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
        }),
      });
      router.push(`/incidents/${incident.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create the emergency case.');
    } finally {
      setSubmitting(false);
    }
  }

  if (user && !hasPermission(user, PERMISSIONS.INCIDENT_CREATE)) {
    return <ErrorBox message="You do not have permission to create emergency cases." />;
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        eyebrow="Emergency intake"
        title="New emergency case"
        description="Describe the patient once, in your own words. Type or dictate below; AI extracts the clinical fields, recommends the nearest suitable hospital and sends the alert automatically."
      />

      {locationError ? <div className="mb-4"><ErrorBox message={locationError} /></div> : null}
      {error ? <div className="mb-4"><ErrorBox message={error} /></div> : null}

      <form onSubmit={onSubmit} className="card-surface p-5 sm:p-7">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-slate-900">Tell us what is happening</h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              One message is enough. Include the patient&apos;s name, age, symptoms, injury, treatment already given,
              equipment needed and a landmark.
            </p>
          </div>
          <span className="hidden shrink-0 items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-[11px] font-semibold text-primary sm:inline-flex">
            <Sparkles className="h-3.5 w-3.5" />
            AI intake
          </span>
        </div>

        <VoiceInput
          label="Patient details"
          value={narrative}
          onChange={setNarrative}
          language={voiceLanguage}
          rows={11}
          required
          placeholder="Example: A 32-year-old male named Ahmed was in a road accident. He has chest pain and a fractured leg, is bleeding and barely conscious. We gave oxygen and bandaged the wound. He needs a ventilator, CT scan and an orthopaedic surgeon. Location: near Peshawar Morris Jirga."
          onCaptureComplete={() =>
            setVoiceNotice('Voice transcript written continuously and corrected by Groq Whisper. Check it word-for-word before submitting; AI will extract the clinical fields on submit.')
          }
          onListeningChange={setVoiceListening}
          hint="Voice writes text while you speak, then improves the full transcript with Groq Whisper through the secure Rescue API. No speech service is perfect, so always review the transcript before sending the case."
        />

        {voiceNotice ? <p className="mt-3 text-xs font-medium text-emerald-700">{voiceNotice}</p> : null}
        {voiceListening ? (
          <p className="mt-2 text-xs text-amber-700">Microphone or transcription is active. Submit is paused until it finishes.</p>
        ) : null}

        <div className="mt-5 flex flex-col gap-4 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs">
            {location ? (
              <p className="font-medium text-emerald-700">
                Device location captured: {location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}
                {location.accuracyMeters === null ? '' : ` (±${Math.round(location.accuracyMeters)} m)`}
              </p>
            ) : (
              <p className="font-medium text-amber-700">Waiting for device location permission.</p>
            )}
            <button
              type="button"
              className="mt-1 inline-flex items-center gap-1.5 font-semibold text-slate-600 hover:text-primary disabled:opacity-50"
              onClick={() => { void locate(); }}
              disabled={locating}
            >
              {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Crosshair className="h-3.5 w-3.5" />}
              {locating ? 'Locating…' : location ? 'Update location' : 'Use my location'}
            </button>
          </div>
          <button type="submit" className="btn-primary w-full sm:w-auto" disabled={submitting || voiceListening}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {submitting ? 'Creating case…' : 'Create emergency case'}
          </button>
        </div>
      </form>
    </div>
  );
}
