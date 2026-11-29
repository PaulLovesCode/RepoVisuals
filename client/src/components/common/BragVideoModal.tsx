import { useCallback, useEffect, useRef, useState } from 'react';
import {
  bragVideoSupported,
  buildVoiceoverScript,
  generateBragVideo,
  type BragVideo,
} from '../../services/bragVideo';
import type { AnalyzeResponse } from '../../types';
import { Icon } from './Icons';

interface BragVideoModalProps {
  analysis: AnalyzeResponse;
  onClose: () => void;
}

type Status = 'generating' | 'done' | 'error';

export function BragVideoModal({ analysis, onClose }: BragVideoModalProps) {
  const [status, setStatus] = useState<Status>('generating');
  const [progress, setProgress] = useState(0);
  const [video, setVideo] = useState<BragVideo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [voiceoverEnabled, setVoiceoverEnabled] = useState(false);
  const latestVideo = useRef<BragVideo | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance === 'function';

  const cancelSpeech = useCallback(() => {
    if (speechSupported) {
      window.speechSynthesis.cancel();
    }
  }, [speechSupported]);

  const speakAd = useCallback(() => {
    if (!speechSupported) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(buildVoiceoverScript(analysis));
    utterance.rate = 1.05;
    window.speechSynthesis.speak(utterance);
  }, [analysis, speechSupported]);

  useEffect(() => {
    const controller = new AbortController();
    if (!bragVideoSupported()) {
      setStatus('error');
      setError('This browser cannot record video. Try Chrome, Edge or Firefox.');
      return () => controller.abort();
    }

    setStatus('generating');
    setProgress(0);
    setError(null);
    setVideo(null);
    if (latestVideo.current) {
      URL.revokeObjectURL(latestVideo.current.url);
      latestVideo.current = null;
    }

    generateBragVideo(analysis, setProgress, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) {
          URL.revokeObjectURL(result.url);
          return;
        }
        latestVideo.current = result;
        setVideo(result);
        setStatus('done');
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setError(caught instanceof Error ? caught.message : 'Video generation failed.');
        setStatus('error');
      });

    return () => controller.abort();
  }, [analysis, attempt]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => () => {
    cancelSpeech();
    if (latestVideo.current) URL.revokeObjectURL(latestVideo.current.url);
  }, [cancelSpeech]);

  const retry = useCallback(() => {
    cancelSpeech();
    setVoiceoverEnabled(false);
    setAttempt((value) => value + 1);
  }, [cancelSpeech]);

  const toggleVoiceover = useCallback(() => {
    if (!speechSupported) return;
    if (voiceoverEnabled) {
      setVoiceoverEnabled(false);
      cancelSpeech();
      return;
    }
    setVoiceoverEnabled(true);
    speakAd();
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      void videoRef.current.play().catch(() => {});
    }
  }, [cancelSpeech, speakAd, speechSupported, voiceoverEnabled]);

  const { owner, name } = analysis.summary.repository;
  const filename = `${owner}-${name}-brag.${video?.extension ?? 'mp4'}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Brag video"
        className="w-full max-w-3xl overflow-hidden rounded-xl border border-[#EAEAEA] bg-white shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-[#EAEAEA] px-5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#111111] text-white">
              <Icon name="play" className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[#111111]">Brag video</h2>
              <p className="truncate text-[11px] text-[#787774]">
                Product explainer &amp; pitch reel for {owner}/{name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#787774] transition-colors hover:bg-[#F7F6F3] hover:text-[#111111]"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        </header>

        <div className="p-5">
          {status === 'generating' && (
            <>
              <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-lg bg-[#0B1120]">
                <div className="absolute inset-0 opacity-40 [background-image:radial-gradient(circle_at_20%_30%,#F43F5E33,transparent_45%),radial-gradient(circle_at_80%_70%,#6366F133,transparent_45%)]" />
                <div className="relative text-center">
                  <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-white/20 bg-white/5">
                    <Icon name="play" className="h-5 w-5 text-white" />
                  </div>
                  <p className="text-sm font-medium text-white">Rendering your product reel…</p>
                  <p className="mt-1 text-xs text-[#9CA3AF]">Keep this tab open for about 15 seconds</p>
                </div>
              </div>
              <div className="mt-4 flex items-center gap-3">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#EAEAEA]">
                  <div
                    className="h-full rounded-full bg-[#111111] transition-[width] duration-200"
                    style={{ width: `${Math.round(progress * 100)}%` }}
                  />
                </div>
                <span className="w-10 text-right font-mono text-[11px] text-[#787774]">
                  {Math.round(progress * 100)}%
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  className="shrink-0 text-[11px] font-medium text-[#787774] underline underline-offset-2 hover:text-[#111111]"
                >
                  Cancel
                </button>
              </div>
            </>
          )}

          {status === 'done' && video && (
            <>
              <video
                ref={videoRef}
                src={video.url}
                controls
                autoPlay
                loop
                playsInline
                onPlay={() => {
                  if (voiceoverEnabled && speechSupported && !window.speechSynthesis.speaking) {
                    speakAd();
                  }
                }}
                onPause={cancelSpeech}
                className="aspect-video w-full rounded-lg bg-black"
              />
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-[11px] text-[#787774]">
                  {video.durationSeconds}s · {Math.max(1, Math.round(video.blob.size / 1_000_000))} MB
                  {video.hasAudio ? ' · with soundtrack' : ''} · ready to share
                </p>
                <div className="flex items-center gap-2">
                  {speechSupported && (
                    <button
                      type="button"
                      onClick={toggleVoiceover}
                      aria-pressed={voiceoverEnabled}
                      className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        voiceoverEnabled
                          ? 'border-[#111111] bg-[#111111] text-white hover:bg-[#2F3437]'
                          : 'border-[#EAEAEA] bg-white text-[#2F3437] hover:bg-[#F7F6F3]'
                      }`}
                    >
                      {voiceoverEnabled ? 'Mute voice' : 'Speak ad'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={retry}
                    className="flex items-center gap-1.5 rounded-md border border-[#EAEAEA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#2F3437] transition-colors hover:bg-[#F7F6F3]"
                  >
                    <Icon name="refresh" className="h-3.5 w-3.5 text-[#787774]" /> Regenerate
                  </button>
                  <a
                    href={video.url}
                    download={filename}
                    className="flex items-center gap-1.5 rounded-md bg-[#111111] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#2F3437]"
                  >
                    <Icon name="download" className="h-3.5 w-3.5" /> Download
                  </a>
                </div>
              </div>
            </>
          )}

          {status === 'error' && (
            <div className="py-8 text-center">
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#FDEBEC] text-[#9F2F2D]">
                <Icon name="alert" className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium text-[#111111]">Could not create the video</p>
              <p className="mx-auto mt-1 max-w-md text-xs text-[#787774]">{error}</p>
              <button
                type="button"
                onClick={retry}
                className="mt-4 rounded-md border border-[#EAEAEA] bg-white px-3 py-1.5 text-xs font-medium text-[#2F3437] transition-colors hover:bg-[#F7F6F3]"
              >
                Try again
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
