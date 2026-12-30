import React, { useCallback, useEffect, useState } from 'react';
import { MdArrowBack, MdCheckCircle, MdDeleteOutline, MdDownload, MdPlayArrow } from 'react-icons/md';
import { useTranslation } from '@/hooks/useTranslation';
import {
  deleteOfflineTTSModel,
  downloadOfflineTTSModel,
  listenOfflineTTSDownloadProgress,
  listOfflineTTSModels,
  OfflineSpeechProvider,
  type OfflineTTSModelInfo,
} from '@/services/tts/providers/offline';
import { BoxedList } from './primitives';

interface OfflineTTSModelsProps {
  onBack: () => void;
}

const formatMB = (bytes: number): string => `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;

const OfflineTTSModels: React.FC<OfflineTTSModelsProps> = ({ onBack }) => {
  const _ = useTranslation();
  const [models, setModels] = useState<OfflineTTSModelInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [progress, setProgress] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const list = await listOfflineTTSModels();
      setModels(list);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    let active = true;
    let cleanup: (() => void) | undefined;
    listenOfflineTTSDownloadProgress((ev) => {
      if (!active) return;
      setDownloadingId(ev.modelId);
      setProgress(ev.percent);
    })
      .then((listener) => {
        if (!active) {
          listener.unregister().catch(() => {});
        } else {
          cleanup = () => {
            listener.unregister().catch(() => {});
          };
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      cleanup?.();
    };
  }, []);

  const handleDownload = async (modelId: string) => {
    if (downloadingId) return;
    setError(null);
    setDownloadingId(modelId);
    setProgress(0);
    try {
      await downloadOfflineTTSModel(modelId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloadingId(null);
      setProgress(0);
    }
  };

  const handleDelete = async (modelId: string) => {
    if (downloadingId) return;
    setError(null);
    try {
      await deleteOfflineTTSModel(modelId);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTest = async (model: OfflineTTSModelInfo) => {
    if (downloadingId || testingId) return;
    setError(null);
    setTestingId(model.id);
    try {
      const sample = model.lang.startsWith('vi')
        ? 'Xin chào, đây là giọng đọc ngoại tuyến trên thiết bị của bạn.'
        : 'Hello, this is your offline voice running on your device.';
      const provider = new OfflineSpeechProvider(true);
      const { audio } = await provider.synthesize(
        { lang: model.lang, text: sample, voice: model.id, pitch: 1 },
        new AbortController().signal,
      );
      const blob = new Blob([audio], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const el = new Audio(url);
      el.onended = () => URL.revokeObjectURL(url);
      el.onerror = () => URL.revokeObjectURL(url);
      await el.play();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className='my-4 w-full space-y-4'>
      <div className='flex items-center gap-2'>
        <button
          type='button'
          onClick={onBack}
          className='btn btn-ghost btn-sm btn-circle'
          aria-label={_('Back')}
        >
          <MdArrowBack size={20} />
        </button>
        <h3 className='text-base font-semibold'>{_('Offline AI Voices')}</h3>
      </div>

      <p className='text-base-content/70 px-1 text-xs'>
        {_(
          'Download Piper VITS voices once to read aloud 100% offline on your device. Installed voices appear automatically in the TTS voice picker.',
        )}
      </p>

      {error && (
        <div className='alert alert-error py-2 text-xs'>
          <span>{error}</span>
        </div>
      )}

      <BoxedList title={_('Available Voices')} cardClassName='overflow-hidden'>
        {loading ? (
          <div className='text-base-content/60 p-4 text-sm'>{_('Loading...')}</div>
        ) : (
          <div className='divide-base-300 divide-y'>
            {models.map((model) => {
              const isDownloading = downloadingId === model.id;
              return (
                <div key={model.id} className='flex items-center justify-between gap-3 px-4 py-3'>
                  <div className='min-w-0 flex-1'>
                    <div className='flex items-center gap-1.5 text-sm font-medium'>
                      <span className='truncate'>{model.name}</span>
                      {model.installed && (
                        <MdCheckCircle className='text-success shrink-0' size={16} />
                      )}
                    </div>
                    <div className='text-base-content/60 text-xs'>
                      {model.lang} · {formatMB(model.sizeBytes)}
                      {isDownloading ? ` · ${progress}%` : ''}
                    </div>
                    {isDownloading && (
                      <progress
                        className='progress progress-primary mt-1.5 h-1.5 w-full'
                        value={progress}
                        max={100}
                      />
                    )}
                  </div>

                  {model.installed ? (
                    <div className='flex shrink-0 items-center gap-1'>
                      <button
                        type='button'
                        disabled={!!downloadingId || !!testingId}
                        onClick={() => handleTest(model)}
                        className='btn btn-ghost btn-sm text-primary'
                        aria-label={_('Preview')}
                      >
                        <MdPlayArrow size={20} />
                      </button>
                      <button
                        type='button'
                        disabled={!!downloadingId || !!testingId}
                        onClick={() => handleDelete(model.id)}
                        className='btn btn-ghost btn-sm text-error'
                        aria-label={_('Delete')}
                      >
                        <MdDeleteOutline size={20} />
                      </button>
                    </div>
                  ) : (
                    <button
                      type='button'
                      disabled={!!downloadingId}
                      onClick={() => handleDownload(model.id)}
                      className='btn btn-primary btn-sm shrink-0 gap-1'
                    >
                      <MdDownload size={16} />
                      <span>{isDownloading ? `${progress}%` : _('Download')}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </BoxedList>
    </div>
  );
};

export default OfflineTTSModels;
