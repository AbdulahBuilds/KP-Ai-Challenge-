import { ServiceUnavailableException } from '@nestjs/common';
import { SpeechService } from './speech.service';

describe('SpeechService', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    (global as any).fetch = originalFetch;
  });

  it('rejects transcription when the Groq key is missing', async () => {
    const service = new SpeechService({ get: () => undefined } as any);

    await expect(
      service.transcribe({
        audioBase64: Buffer.from('audio').toString('base64'),
        mimeType: 'audio/webm',
      }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('returns the transcript from Groq without exposing the key to the client', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      text: async () => 'Patient is conscious and bleeding from the leg',
    });
    (global as any).fetch = fetchMock;
    const values: Record<string, string> = { GROQ_API_KEY: 'test-key' };
    const service = new SpeechService({ get: (key: string) => values[key] } as any);

    const result = await service.transcribe({
      audioBase64: Buffer.from('audio').toString('base64'),
      mimeType: 'audio/webm',
      language: 'en-US',
    });

    expect(result).toEqual({
      text: 'Patient is conscious and bleeding from the leg',
      model: 'whisper-large-v3',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.groq.com/openai/v1/audio/transcriptions');
    expect(init.headers.Authorization).toBe('Bearer test-key');
    expect(init.body).toBeInstanceOf(FormData);
  });
});
