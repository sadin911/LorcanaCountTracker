import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ALL_CARDS } from '../../data/catalogue';
import { useScrollLock } from '../../hooks/useScrollLock';
import { selectActiveCollection, useCollectionStore } from '../../store/collectionStore';
import type { FinishKey, LorcanaCard } from '../../types/card';
import { cardDisplayName, rarityLabel } from '../../types/card';
import { totalCopies } from '../../types/collection';
import { handleCardImageError, resolveCardImageUrl } from '../../utils/cardImage';
import { matchLorcanaCardsFromOcr } from '../../utils/cardOcrMatcher';
import { RARITY_STYLES } from '../../constants/lorcana';

interface TesseractWorker {
  recognize: (image: string | File | Blob | HTMLCanvasElement) => Promise<{ data: { text: string } }>;
  terminate: () => Promise<unknown>;
}

interface TesseractModule {
  createWorker: (langs?: string) => Promise<TesseractWorker>;
}

const TESSERACT_CDN_URL: string = 'https://cdn.jsdelivr.net/npm/tesseract.js@7/+esm';

interface Props {
  onClose: () => void;
}

export function CardCameraScannerModal({ onClose }: Props) {
  useScrollLock();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isProcessingOcr, setIsProcessingOcr] = useState(false);
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [ocrRawText, setOcrRawText] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [finish, setFinish] = useState<FinishKey>('normal');
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const activeCollection = useCollectionStore(selectActiveCollection);
  const incrementFinish = useCollectionStore((s) => s.incrementFinish);

  const ownedCards = activeCollection?.cards ?? {};

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopCamera();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, stopCamera]);

  const startCamera = useCallback(async () => {
    setCameraError(null);
    setFeedback(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera is unavailable in this browser or context. Use photo upload or manual code entry below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Permission denied or no camera device detected.';
      setCameraError(`Unable to start camera (${message}). Use photo upload or manual code entry below.`);
      setCameraActive(false);
    }
  }, []);

  const runOcr = useCallback(async (source: File | Blob | HTMLCanvasElement) => {
    setIsProcessingOcr(true);
    setFeedback(null);
    setOcrStatus('Loading OCR engine...');
    let worker: TesseractWorker | null = null;
    try {
      // Dynamic runtime CDN import keeps tesseract.js completely out of node_modules and the bundle.
      const mod = (await import(/* @vite-ignore */ TESSERACT_CDN_URL)) as TesseractModule;
      worker = await mod.createWorker('eng');
      setOcrStatus('Reading printed collector code...');
      const { data } = await worker.recognize(source);
      const text = (data?.text ?? '').trim();
      setOcrRawText(text);
      if (text) {
        setManualInput(text.replace(/\s+/g, ' ').slice(0, 120));
        setOcrStatus('Scan complete. Verify match below and add to binder.');
      } else {
        setOcrStatus('No readable text detected. Try clearer lighting or enter the code manually.');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'OCR failed to load';
      setOcrStatus(`OCR unavailable (${message}). You can still type the card code manually below.`);
    } finally {
      if (worker) {
        await worker.terminate().catch(() => {});
      }
      setIsProcessingOcr(false);
    }
  }, []);

  const handleCaptureFrame = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !cameraActive) return;
    const width = video.videoWidth || 640;
    const height = video.videoHeight || 480;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    await runOcr(canvas);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await runOcr(file);
  };

  const matches = useMemo(
    () => matchLorcanaCardsFromOcr(manualInput || ocrRawText, ALL_CARDS, 6),
    [manualInput, ocrRawText]
  );

  const handleAddCard = (card: LorcanaCard) => {
    const targetFinish: FinishKey = card.finishes.includes(finish)
      ? finish
      : card.finishes[0] ?? 'normal';
    const prevCount = ownedCards[card.id]?.variants?.[targetFinish] ?? 0;
    incrementFinish(card.id, targetFinish);
    setFeedback({
      ok: true,
      message: `Added ${cardDisplayName(card)} (${card.id}) · ${targetFinish === 'foil' ? 'Foil' : 'Normal'} (${prevCount + 1} owned)`,
    });
  };

  const handleSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) {
      setFeedback({ ok: false, message: 'Enter a Lorcana code (e.g. 1-42, 42/204 · EN · 1, P1-11, DLP-1).' });
      return;
    }
    if (matches.length === 0) {
      setFeedback({ ok: false, message: `No card matched "${manualInput.trim()}". Check the set and number.` });
      return;
    }
    handleAddCard(matches[0].card);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/85 backdrop-blur-md animate-fade-in"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))',
        paddingLeft: 'max(0.75rem, env(safe-area-inset-left, 0px))',
        paddingRight: 'max(0.75rem, env(safe-area-inset-right, 0px))',
      }}
      onClick={() => {
        stopCamera();
        onClose();
      }}
    >
      <div
        data-testid="camera-scanner-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[92vh] overflow-y-auto overscroll-contain scrollbar-thin rounded-3xl border border-[#c8b07b]/40 bg-[#131627]/95 backdrop-blur-2xl shadow-2xl shadow-black/90 p-4 sm:p-5 space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#c8b07b]/15 border border-[#c8b07b]/40 flex items-center justify-center text-[#dfc792] shrink-0">
              <svg
                className="w-5 h-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-100 leading-tight">
                Camera &amp; Photo Card Scanner
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Active Binder: <span className="text-[#dfc792] font-semibold">{activeCollection?.name ?? 'My Main Binder'}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close scanner"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="w-9 h-9 rounded-xl bg-[#1b2038] border border-[#c8b07b]/30 text-slate-400 hover:text-slate-100 hover:bg-[#252a48] flex items-center justify-center font-bold shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Camera / Upload Section */}
        <div className="rounded-2xl border border-[#c8b07b]/25 bg-[#0d1020] p-3 space-y-2.5">
          <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl bg-[#131627] border border-slate-800 flex items-center justify-center">
            <video
              ref={videoRef}
              playsInline
              muted
              className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
            />
            {cameraActive && (
              <div className="pointer-events-none absolute inset-x-6 bottom-4 h-12 rounded-lg border-2 border-[#dfc792]/80 bg-black/20 flex items-center justify-center">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#dfc792] drop-shadow">
                  Align bottom card code (e.g. 42/204 · EN · 1)
                </span>
              </div>
            )}
            {!cameraActive && (
              <div className="text-center px-4 space-y-2">
                <p className="text-xs font-semibold text-slate-300">
                  Start live camera or upload a photo of the card footer code
                </p>
                <p className="text-[10px] text-slate-400">
                  Supports printed codes like <span className="font-mono text-[#dfc792]">42/204 · EN · 1</span>,{' '}
                  <span className="font-mono text-[#dfc792]">P1-11</span>, <span className="font-mono text-[#dfc792]">DLP-1</span>
                </p>
              </div>
            )}
          </div>
          <canvas ref={canvasRef} className="hidden" />

          {cameraError && (
            <p className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-xl px-3 py-2">
              {cameraError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {!cameraActive ? (
              <button
                type="button"
                onClick={() => void startCamera()}
                className="flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] hover:brightness-110 active:scale-[0.98] text-[#131627] text-xs font-extrabold transition-all flex items-center justify-center gap-1.5"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                  <circle cx="12" cy="13" r="4" />
                </svg>
                <span>Start Camera</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isProcessingOcr}
                  onClick={() => void handleCaptureFrame()}
                  className="flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] hover:brightness-110 disabled:opacity-50 text-[#131627] text-xs font-extrabold transition-all"
                >
                  {isProcessingOcr ? 'Scanning...' : 'Capture & Scan'}
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="py-2 px-3 rounded-xl bg-[#1b2038] border border-slate-700 text-xs font-bold text-slate-300 hover:text-white"
                >
                  Stop
                </button>
              </>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => void handleFileUpload(e)}
            />
            <button
              type="button"
              disabled={isProcessingOcr}
              onClick={() => fileInputRef.current?.click()}
              className="flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-[#1b2038] hover:bg-[#252c4d] border border-[#c8b07b]/40 text-xs font-bold text-[#dfc792] disabled:opacity-50 transition-all flex items-center justify-center gap-1.5"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              <span>{isProcessingOcr ? 'Processing...' : 'Upload Photo OCR'}</span>
            </button>
          </div>

          {ocrStatus && (
            <p className="text-[11px] text-sky-300 bg-sky-950/40 border border-sky-500/30 rounded-xl px-3 py-1.5">
              {ocrStatus}
            </p>
          )}
        </div>

        {/* Manual Code Entry & Finish Toggle */}
        <form onSubmit={handleSubmitForm} className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="camera-manual-code-input" className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
              Manual Code / OCR Text
            </label>
            <div className="inline-flex rounded-xl bg-[#1b2038] border border-[#c8b07b]/25 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                data-testid="camera-finish-normal"
                onClick={() => setFinish('normal')}
                className={`px-2.5 py-1 rounded-lg transition-all ${
                  finish === 'normal'
                    ? 'bg-[#c8b07b] text-[#131627]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                ▫️ Normal
              </button>
              <button
                type="button"
                data-testid="camera-finish-foil"
                onClick={() => setFinish('foil')}
                className={`px-2.5 py-1 rounded-lg transition-all ${
                  finish === 'foil'
                    ? 'bg-cyan-400 text-[#131627]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                ✨ Foil
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              id="camera-manual-code-input"
              data-testid="camera-manual-code-input"
              type="text"
              value={manualInput}
              onChange={(e) => {
                setManualInput(e.target.value);
                setFeedback(null);
              }}
              placeholder="e.g. 1-42, 42/204 · EN · 1, P1-11, s1 42, DLP-1"
              autoComplete="off"
              className="flex-1 px-3 py-2.5 rounded-xl bg-[#1b2038] border border-[#c8b07b]/35 text-sm text-slate-100 placeholder:text-slate-500 font-mono focus:outline-none focus:border-[#dfc792]"
            />
            <button
              type="submit"
              data-testid="camera-scanner-submit-btn"
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#dfc792] via-[#c8b07b] to-[#b39552] hover:brightness-110 active:scale-95 text-[#131627] text-xs font-extrabold whitespace-nowrap transition-all"
            >
              + Add Card
            </button>
          </div>
        </form>

        {/* Feedback Banner */}
        {feedback && (
          <div
            data-testid="camera-scanner-feedback"
            className={`rounded-xl px-3 py-2 text-xs font-semibold border ${
              feedback.ok
                ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
            }`}
          >
            {feedback.message}
          </div>
        )}

        {/* Live Match Candidates */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
            <span>Matched Cards ({matches.length})</span>
            {manualInput.trim() && matches.length > 0 && (
              <span className="text-[#dfc792]">Top: {matches[0].card.id} ({Math.round(matches[0].confidence * 100)}%)</span>
            )}
          </div>

          {matches.length === 0 ? (
            <p className="text-xs text-slate-500 italic text-center py-4 rounded-xl bg-[#0d1020] border border-slate-800">
              {manualInput.trim()
                ? 'No matching Lorcana card found. Try another format like 1-42 or card name.'
                : 'Type a printed code or scan a card to see instant matches.'}
            </p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto scrollbar-thin">
              {matches.map(({ card, confidence, matchedBy }) => {
                const copies = totalCopies(ownedCards[card.id]?.variants);
                const imgUrl = resolveCardImageUrl(card.setCode, card.collectorNumber, false);
                return (
                  <div
                    key={card.id}
                    className="flex items-center gap-3 p-2 rounded-xl bg-[#1b2038] border border-[#c8b07b]/25 hover:border-[#c8b07b]/60 transition-colors"
                  >
                    <img
                      src={imgUrl}
                      alt={cardDisplayName(card)}
                      onError={(e) => handleCardImageError(e, card.setCode, card.collectorNumber)}
                      className="w-10 h-14 object-cover rounded-md border border-slate-700 shrink-0 bg-[#131627]"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold text-slate-100 truncate">
                        {cardDisplayName(card)}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10px]">
                        <span className="font-mono font-bold text-[#dfc792]">{card.id}</span>
                        <span className={RARITY_STYLES[card.rarity]}>{rarityLabel(card.rarity)}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 uppercase">
                          {matchedBy} · {Math.round(confidence * 100)}%
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-400 mt-0.5 truncate">
                        {card.setName} · Owned: <strong className="text-slate-200">{copies}</strong>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleAddCard(card)}
                      className="px-3 py-2 rounded-xl bg-[#c8b07b]/20 hover:bg-[#c8b07b] text-[#dfc792] hover:text-[#131627] border border-[#c8b07b]/40 text-xs font-extrabold shrink-0 transition-all active:scale-95"
                    >
                      +1
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
