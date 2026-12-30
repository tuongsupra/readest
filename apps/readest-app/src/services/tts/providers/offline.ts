import { addPluginListener, invoke, type PluginListener } from '@tauri-apps/api/core';
import { MULTILINGUAL_LANG, type TTSVoice, type TTSVoicesGroup } from '../types';
import {
  type SpeechProvider,
  SpeechSynthesisPermanentError,
  type SpeechSynthesisRequest,
  type SpeechSynthesisResult,
} from './types';

export const OFFLINE_TTS_PROVIDER_ID = 'offline-tts';

export interface OfflineTTSModelInfo {
  id: string;
  name: string;
  lang: string;
  sizeBytes: number;
  installed: boolean;
}

export interface OfflineTTSDownloadProgress {
  modelId: string;
  percent: number;
}

const decodeBase64 = (base64: string): ArrayBuffer => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
};

export const listOfflineTTSModels = async (): Promise<OfflineTTSModelInfo[]> => {
  const res = await invoke<{ models: OfflineTTSModelInfo[] }>(
    'plugin:native-tts|offline_tts_list_models',
  );
  return res?.models ?? [];
};

export const downloadOfflineTTSModel = async (modelId: string): Promise<void> => {
  await invoke('plugin:native-tts|offline_tts_download_model', {
    payload: { modelId },
  });
};

export const deleteOfflineTTSModel = async (modelId: string): Promise<void> => {
  await invoke('plugin:native-tts|offline_tts_delete_model', {
    payload: { modelId },
  });
};

export const listenOfflineTTSDownloadProgress = async (
  onProgress: (event: OfflineTTSDownloadProgress) => void,
): Promise<PluginListener> => {
  return addPluginListener<OfflineTTSDownloadProgress>(
    'native-tts',
    'offline_tts_download_progress',
    onProgress,
  );
};

/**
 * On-device Sherpa-ONNX (Piper VITS) speech provider for Android.
 *
 * Synthesizes 16-bit PCM WAV buffers completely offline via the native-tts
 * plugin so Readest's BufferedTTSClient handles queueing, background playback,
 * lock-screen controls, and Sonic speed adjustment automatically.
 */
export class OfflineSpeechProvider implements SpeechProvider {
  readonly id = OFFLINE_TTS_PROVIDER_ID;
  readonly label = 'Offline AI';

  private isAndroid: boolean;

  constructor(isAndroid: boolean) {
    this.isAndroid = isAndroid;
  }

  async init(): Promise<boolean> {
    if (!this.isAndroid) return false;
    try {
      await listOfflineTTSModels();
      return true;
    } catch {
      return false;
    }
  }

  async getAllVoices(): Promise<TTSVoice[]> {
    if (!this.isAndroid) return [];
    try {
      const models = await listOfflineTTSModels();
      return models
        .filter((m) => m.installed)
        .map((m) => ({
          id: m.id,
          name: m.name,
          // Exposed as multilingual so installed offline voices remain selectable
          // and never get dropped on books with missing or mismatched OPF language tags.
          lang: MULTILINGUAL_LANG,
          disabled: false,
        }));
    } catch {
      return [];
    }
  }

  groupVoices(voices: TTSVoice[]): Omit<TTSVoicesGroup, 'engine' | 'disabled'>[] {
    if (voices.length === 0) return [];
    return [
      {
        id: this.id,
        name: this.label,
        voices,
      },
    ];
  }

  async synthesize(
    req: SpeechSynthesisRequest,
    signal: AbortSignal,
  ): Promise<SpeechSynthesisResult> {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const text = req.text.trim();
    if (!text) {
      throw new SpeechSynthesisPermanentError('Empty text');
    }

    const res = await invoke<{ audioBase64: string; sampleRate: number }>(
      'plugin:native-tts|offline_tts_synthesize',
      {
        payload: {
          modelId: req.voice,
          text,
          sid: 0,
        },
      },
    );

    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    if (!res?.audioBase64) {
      throw new SpeechSynthesisPermanentError('Offline TTS returned empty audio');
    }

    return {
      audio: decodeBase64(res.audioBase64),
      boundaries: [],
    };
  }
}
