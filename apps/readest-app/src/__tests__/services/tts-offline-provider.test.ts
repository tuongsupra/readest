// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

const invokeMock = vi.hoisted(() => vi.fn());

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
  addPluginListener: vi.fn(),
}));

import {
  OfflineSpeechProvider,
  OFFLINE_TTS_PROVIDER_ID,
} from '@/services/tts/providers/offline';
import { SpeechSynthesisPermanentError } from '@/services/tts/providers/types';
import { MULTILINGUAL_LANG } from '@/services/tts/types';

describe('OfflineSpeechProvider', () => {
  beforeEach(() => {
    invokeMock.mockReset();
  });

  it('disables itself on non-Android platforms', async () => {
    const provider = new OfflineSpeechProvider(false);
    expect(await provider.init()).toBe(false);
    expect(await provider.getAllVoices()).toEqual([]);
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it('returns only installed models as voices on Android', async () => {
    invokeMock.mockResolvedValue({
      models: [
        {
          id: 'vits-piper-vi_VN-vais1000-medium-int8',
          name: 'Tiếng Việt · Vais1000 (Nhẹ)',
          lang: 'vi-VN',
          sizeBytes: 21574925,
          installed: true,
        },
        {
          id: 'vits-piper-en_US-amy-medium-int8',
          name: 'English (US) · Amy (Fast)',
          lang: 'en-US',
          sizeBytes: 21028122,
          installed: false,
        },
      ],
    });

    const provider = new OfflineSpeechProvider(true);
    expect(provider.id).toBe(OFFLINE_TTS_PROVIDER_ID);
    expect(await provider.init()).toBe(true);
    const voices = await provider.getAllVoices();
    expect(voices).toEqual([
      {
        id: 'vits-piper-vi_VN-vais1000-medium-int8',
        name: 'Tiếng Việt · Vais1000 (Nhẹ)',
        lang: MULTILINGUAL_LANG,
        disabled: false,
      },
    ]);
    expect(provider.groupVoices(voices)).toEqual([
      {
        id: OFFLINE_TTS_PROVIDER_ID,
        name: 'Offline AI',
        voices,
      },
    ]);
  });

  it('synthesizes base64 WAV into an ArrayBuffer', async () => {
    const sampleBytes = new Uint8Array([82, 73, 70, 70]); // "RIFF"
    invokeMock.mockResolvedValue({
      audioBase64: Buffer.from(sampleBytes).toString('base64'),
      sampleRate: 22050,
    });

    const provider = new OfflineSpeechProvider(true);
    const controller = new AbortController();
    const res = await provider.synthesize(
      { lang: 'vi-VN', text: 'Xin chào', voice: 'vits-piper-vi_VN-vais1000-medium-int8', pitch: 1 },
      controller.signal,
    );

    expect(new Uint8Array(res.audio)).toEqual(sampleBytes);
    expect(res.boundaries).toEqual([]);
    expect(invokeMock).toHaveBeenCalledWith('plugin:native-tts|offline_tts_synthesize', {
      payload: {
        modelId: 'vits-piper-vi_VN-vais1000-medium-int8',
        text: 'Xin chào',
        sid: 0,
      },
    });
  });

  it('rejects empty text with SpeechSynthesisPermanentError', async () => {
    const provider = new OfflineSpeechProvider(true);
    await expect(
      provider.synthesize(
        { lang: 'vi-VN', text: '   ', voice: 'vits-piper-vi_VN-vais1000-medium-int8', pitch: 1 },
        new AbortController().signal,
      ),
    ).rejects.toBeInstanceOf(SpeechSynthesisPermanentError);
  });
});
