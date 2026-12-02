import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface TranscribeAudioInput {
  audioBase64: string;
  mimeType: string;
  language?: string;
}

export interface TranscriptionResult {
  text: string;
  model: string;
}

const TRANSCRIPTION_PROMPT =
  'Rescue 1122 emergency intake in Khyber Pakhtunkhwa, Pakistan. Transcribe every spoken word exactly and completely, with punctuation, without summarizing, editing, translating, or omitting anything. Preserve patient names, ages, genders, symptoms, injuries, treatments, medicines, equipment, and local place names such as Peshawar, Kohat, Abbottabad, Mardan and Morris Jirga exactly as spoken. If the speaker uses Urdu or Pashto words, keep them (Pakistani Roman Urdu is acceptable for Urdu).';

@Injectable()
export class SpeechService {
  constructor(private readonly config: ConfigService) {}

  async transcribe(input: TranscribeAudioInput): Promise<TranscriptionResult> {
    const apiKey = this.config.get<string>('GROQ_API_KEY')?.trim();
    if (!apiKey) {
      throw new ServiceUnavailableException('Server voice transcription is not configured. Add GROQ_API_KEY.');
    }

    const maxBytes = Number(this.config.get<string>('SPEECH_MAX_AUDIO_BYTES') ?? 12_000_000);
    const timeoutMs = Number(this.config.get<string>('GROQ_STT_TIMEOUT_MS') ?? 60_000);
    const model = this.config.get<string>('GROQ_STT_MODEL')?.trim() || 'whisper-large-v3';
    const baseUrl = (this.config.get<string>('GROQ_STT_BASE_URL')?.trim() || 'https://api.groq.com/openai/v1').replace(/\/$/, '');

    const buffer = Buffer.from(input.audioBase64, 'base64');
    if (!buffer.length) throw new BadRequestException('Audio data is empty');
    if (buffer.length > maxBytes) {
      throw new PayloadTooLargeException(`Audio recording exceeds the ${Math.round(maxBytes / 1_000_000)} MB limit`);
    }

    const form = new FormData();
    form.append('file', new Blob([buffer], { type: input.mimeType }), this.fileName(input.mimeType));
    form.append('model', model);
    form.append('response_format', 'text');
    form.append('temperature', '0');
    form.append('prompt', TRANSCRIPTION_PROMPT);
    const language = this.languageHint(input.language);
    if (language) form.append('language', language);

    let response: Response;
    try {
      response = await fetch(`${baseUrl}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      throw new BadGatewayException('Groq transcription service could not be reached');
    }

    if (!response.ok) {
      const detail = await this.safeDetail(response);
      throw new BadGatewayException(`Groq transcription failed (${response.status})${detail ? `: ${detail}` : ''}`);
    }

    const text = await this.parseText(response);
    if (!text) throw new BadGatewayException('Groq transcription returned an empty transcript');
    return { text, model };
  }

  private fileName(mimeType: string): string {
    if (mimeType.includes('mp4')) return 'dictation.m4a';
    if (mimeType.includes('ogg')) return 'dictation.ogg';
    if (mimeType.includes('wav')) return 'dictation.wav';
    if (mimeType.includes('mpeg')) return 'dictation.mp3';
    return 'dictation.webm';
  }

  private languageHint(language?: string): string | undefined {
    const code = language?.trim().toLowerCase().split('-')[0];
    return code && /^[a-z]{2}$/.test(code) ? code : undefined;
  }

  private async safeDetail(response: Response): Promise<string> {
    try {
      const text = (await response.text()).trim();
      return text.slice(0, 240);
    } catch {
      return '';
    }
  }

  private async parseText(response: Response): Promise<string> {
    const body = (await response.text()).trim();
    if (!body) return '';
    if (!body.startsWith('{')) return body;
    try {
      const parsed = JSON.parse(body) as { text?: unknown };
      return typeof parsed.text === 'string' ? parsed.text.trim() : '';
    } catch {
      return '';
    }
  }
}
