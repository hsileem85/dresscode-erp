import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  ImagePlus,
  KeyRound,
  Layers,
  Maximize2,
  Paperclip,
  RefreshCw,
  RotateCcw,
  Scissors,
  Send,
  Settings2,
  Shirt,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { erpDb, newUuid } from '../../lib/supabase';
import {
  buildDesignSystemInstruction,
  compressDesignImage,
  dataUrlToParts,
  GEMINI_IMAGE_MODELS,
  generateDesignTurn,
  getStoredDriveUploadSecret,
  getStoredDriveUploadUrl,
  getStoredGeminiKey,
  getStoredGeminiModel,
  setStoredDriveUploadSecret,
  setStoredDriveUploadUrl,
  setStoredGeminiKey,
  setStoredGeminiModel,
  type DesignChatTurn,
  type DesignStyleMode,
  type ModelDesignContext,
} from '../../utils/aiDesignStudio';
import { formatCairoTime } from '../../utils/cairoTime';

interface ModelDesignStudioModalProps {
  open: boolean;
  onClose: () => void;
  modelId: string;
  modelContext: ModelDesignContext;
  currentDesignImageUrl?: string | null;
  currentDesignPrompt?: string | null;
  cloudConnected: boolean;
  onSaveDesignToModel: (payload: { imageUrl: string; designPrompt: string }) => void;
}

const STYLE_MODES: {
  id: DesignStyleMode;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    id: 'tech_sheet',
    label: 'لوحة متكاملة (تصميم + باترون)',
    desc: 'صورة الموديل بجانب السكتش الفني للورشة',
    icon: Layers,
  },
  {
    id: 'pattern_flat',
    label: 'باترون فني للورشة (Flat Sketch)',
    desc: 'رسم فني أمامي وخلفي واضح للطباعة مع إذن التسليم',
    icon: Scissors,
  },
  {
    id: 'fashion',
    label: 'تصميم أزياء استوديو',
    desc: 'عرض واقعي للموديل وتفاصيل القماش والانسيابية',
    icon: Shirt,
  },
];

export const ModelDesignStudioModal: React.FC<ModelDesignStudioModalProps> = ({
  open,
  onClose,
  modelId,
  modelContext,
  currentDesignImageUrl,
  currentDesignPrompt,
  cloudConnected,
  onSaveDesignToModel,
}) => {
  const [styleMode, setStyleMode] = useState<DesignStyleMode>('tech_sheet');
  const [messages, setMessages] = useState<DesignChatTurn[]>([]);
  const [promptInput, setPromptInput] = useState('');
  const [attachedImage, setAttachedImage] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: string;
    label: string;
  } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [savingImageId, setSavingImageId] = useState<string | null>(null);
  const [savedImageId, setSavedImageId] = useState<string | null>(null);
  const [savedProviderLabel, setSavedProviderLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Connection Settings (Edge Function vs Direct Gemini API Key + Optional Google Drive Web App)
  const [showSettings, setShowSettings] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState(() => getStoredGeminiKey());
  const [selectedModel, setSelectedModel] = useState(() => getStoredGeminiModel());
  const [driveUrlDraft, setDriveUrlDraft] = useState(() => getStoredDriveUploadUrl());
  const [driveSecretDraft, setDriveSecretDraft] = useState(() => getStoredDriveUploadSecret());
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);
  const [mobileViewport, setMobileViewport] = useState<{
    height: number;
    offsetTop: number;
  } | null>(null);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Lock background page scroll strictly (prevents iOS/Android rubber-band background scrolling)
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const scrollY = window.scrollY;
    const html = document.documentElement;
    const body = document.body;

    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlOverscroll = html.style.overscrollBehavior;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyPosition = body.style.position;
    const prevBodyTop = body.style.top;
    const prevBodyLeft = body.style.left;
    const prevBodyRight = body.style.right;
    const prevBodyWidth = body.style.width;
    const prevBodyOverscroll = body.style.overscrollBehavior;

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';

    return () => {
      html.style.overflow = prevHtmlOverflow;
      html.style.overscrollBehavior = prevHtmlOverscroll;
      body.style.overflow = prevBodyOverflow;
      body.style.position = prevBodyPosition;
      body.style.top = prevBodyTop;
      body.style.left = prevBodyLeft;
      body.style.right = prevBodyRight;
      body.style.width = prevBodyWidth;
      body.style.overscrollBehavior = prevBodyOverscroll;
      window.scrollTo(0, scrollY);
    };
  }, [open]);

  // Fit studio cleanly above the on-screen mobile keyboard via VisualViewport API
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const vv = window.visualViewport;
    const updateViewport = () => {
      if (window.innerWidth >= 640 || !vv) {
        setMobileViewport(null);
        return;
      }
      setMobileViewport({
        height: Math.round(vv.height),
        offsetTop: Math.max(0, Math.round(vv.offsetTop)),
      });
    };
    updateViewport();
    vv?.addEventListener('resize', updateViewport);
    vv?.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);
    return () => {
      vv?.removeEventListener('resize', updateViewport);
      vv?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxUrl) {
          setLightboxUrl(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, lightboxUrl, onClose]);

  useEffect(() => {
    if (open && chatScrollRef.current) {
      chatScrollRef.current.scrollTo({
        top: chatScrollRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [open, messages.length, generating]);

  if (!open) return null;

  const hasLocalKey = Boolean(getStoredGeminiKey());
  const fabricHint =
    modelContext.fabrics.length > 0 ? `من قماش ${modelContext.fabrics[0]}` : 'بقماش انسيابي أنيق';

  const quickPrompts = [
    `صمّم ${modelContext.category || 'موديل'} (${modelContext.modelName}) ${fabricHint} بقصة عصرية ومحتشمة مع توضيح تفاصيل الياقة والأكمام والجيوب`,
    `ارسم باترون وسكتش فني واضح (أمامي وخلفي) لـ ${modelContext.modelName} بخطوط خياطة وقصّات واضحة لتسليمه للورشة`,
    'أضف حزام خصر وكسرات أمامية خفيفة وأكمام واسعة بأسورة أنيقة',
    'أظهر الظهر والتفاصيل الجانبية للقطعة بشكل واضح للخياط مع الحفاظ على نفس التصميم',
  ];

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    setStoredGeminiKey(apiKeyDraft);
    setStoredGeminiModel(selectedModel);
    setStoredDriveUploadUrl(driveUrlDraft);
    setStoredDriveUploadSecret(driveSecretDraft);
    setSettingsSavedMsg(
      'تم حفظ إعدادات Gemini و Google Drive بنجاح ✓'
    );
    setErrorMsg(null);
    setTimeout(() => setSettingsSavedMsg(null), 3000);
  };

  const handleAttachFile = async (file: File) => {
    try {
      const compressed = await compressDesignImage(file, 1024, 0.85);
      setAttachedImage({
        dataUrl: compressed.dataUrl,
        base64: compressed.base64,
        mimeType: compressed.mimeType,
        label: file.name || 'صورة مرجعية',
      });
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر قراءة الصورة المرفقة.');
    }
  };

  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          await handleAttachFile(file);
          return;
        }
      }
    }
  };

  const handleUseExistingAsReference = async (imageUrl: string, label: string) => {
    try {
      const compressed = await compressDesignImage(imageUrl, 1024, 0.85);
      setAttachedImage({
        dataUrl: compressed.dataUrl,
        base64: compressed.base64,
        mimeType: compressed.mimeType,
        label,
      });
      setErrorMsg(null);
    } catch {
      setErrorMsg('تعذّر تحميل هذه الصورة كمرجع للتعديل.');
    }
  };

  const handleSend = async (customPrompt?: string) => {
    const text = (customPrompt ?? promptInput).trim();
    if ((!text && !attachedImage) || generating) return;

    const userTurn: DesignChatTurn = {
      id: newUuid(),
      role: 'user',
      text: text || 'قم بتحسين هذا التصميم ورسم نسخة واضحة واحترافية للورشة.',
      imageDataUrl: attachedImage?.dataUrl || null,
      imageBase64: attachedImage?.base64 || null,
      imageMimeType: attachedImage?.mimeType || null,
      createdAt: formatCairoTime(),
    };

    const nextHistory = [...messages, userTurn];
    setMessages(nextHistory);
    setPromptInput('');
    setAttachedImage(null);
    setErrorMsg(null);
    setGenerating(true);

    try {
      const systemInstruction = buildDesignSystemInstruction(modelContext, styleMode);
      const res = await generateDesignTurn({
        messages: nextHistory,
        systemInstruction,
        preferredModel: selectedModel,
        aspectRatio: styleMode === 'fashion' ? '3:4' : '4:3',
      });

      // Compress returned image right away so subsequent chat turns stay fast & small
      let compactDataUrl = res.imageDataUrl;
      let compactBase64 = res.imageBase64;
      let compactMime = res.imageMimeType;

      if (res.imageDataUrl) {
        try {
          const compressed = await compressDesignImage(res.imageDataUrl, 1024, 0.86);
          compactDataUrl = compressed.dataUrl;
          compactBase64 = compressed.base64;
          compactMime = compressed.mimeType;
        } catch {
          // keep original if canvas fails
        }
      }

      const aiTurn: DesignChatTurn = {
        id: newUuid(),
        role: 'model',
        text:
          res.text ||
          (compactDataUrl
            ? 'تم توليد التصميم المطلوب! يمكنك اعتماده وحفظه مباشرة في بطاقة الموديل أو طلب أي تعديلات إضافية.'
            : 'تم استلام الرد.'),
        imageDataUrl: compactDataUrl,
        imageBase64: compactBase64,
        imageMimeType: compactMime,
        createdAt: formatCairoTime(),
        modelUsed: res.modelUsed,
      };

      setMessages((prev) => [...prev, aiTurn]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر توليد التصميم حالياً.';
      setErrorMsg(msg);
      if (
        msg.includes('إعدادات الاتصال') ||
        msg.includes('GEMINI_API_KEY') ||
        msg.includes('ai-design-studio')
      ) {
        setShowSettings(true);
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveTurnToModel = async (turn: DesignChatTurn) => {
    if (!turn.imageDataUrl) return;
    setSavingImageId(turn.id);
    setErrorMsg(null);
    try {
      const compressed = await compressDesignImage(turn.imageDataUrl, 1024, 0.84);
      let finalUrl = compressed.dataUrl;
      let providerLabel = 'محفوظ داخل الموديل';

      if (cloudConnected || getStoredDriveUploadUrl()) {
        const uploaded = await erpDb.uploadModelDesignImage({
          modelId,
          sku: modelContext.sku,
          modelName: modelContext.modelName,
          blob: compressed.blob,
          base64: compressed.base64,
          mimeType: compressed.mimeType,
        });
        if (uploaded.url) {
          finalUrl = uploaded.url;
          providerLabel =
            uploaded.provider === 'google_drive'
              ? 'تم الحفظ على Google Drive ✓'
              : 'تم الحفظ على السحابة ✓';
        }
        if (uploaded.provider !== 'google_drive' && uploaded.driveError) {
          setErrorMsg(
            `تم حفظ الصورة بنجاح، لكن تعذر الرفع إلى Google Drive: ${uploaded.driveError}`
          );
        }
      }

      // Build concise clean design summary (strip raw markdown ** / * bullets for dispatch slip print)
      const cleanForPrint = (raw: string) =>
        raw
          .replace(/\*\*(.*?)\*\*/g, '$1')
          .replace(/^\s*\*\s+/gm, '• ')
          .trim();
      const turnIdx = messages.findIndex((m) => m.id === turn.id);
      const prevUserText =
        turnIdx > 0 && messages[turnIdx - 1]?.role === 'user' ? messages[turnIdx - 1].text : '';
      const designPromptSummary = [prevUserText, turn.text]
        .map(cleanForPrint)
        .filter(Boolean)
        .join('\n— ')
        .slice(0, 600);

      onSaveDesignToModel({
        imageUrl: finalUrl,
        designPrompt: designPromptSummary || currentDesignPrompt || '',
      });
      setSavedImageId(turn.id);
      setSavedProviderLabel(providerLabel);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذر حفظ صورة التصميم في الموديل.');
    } finally {
      setSavingImageId(null);
    }
  };

  const handleDownloadImage = (dataUrl: string, suffix = 'design') => {
    const parts = dataUrlToParts(dataUrl);
    const ext = parts?.mimeType.includes('webp')
      ? 'webp'
      : parts?.mimeType.includes('jpeg')
      ? 'jpg'
      : 'png';
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${(modelContext.sku || 'DressCode').replace(/[^A-Za-z0-9_-]/g, '_')}_${suffix}.${ext}`;
    a.click();
  };

  const modalMarkup = (
    <div
      className="fixed left-0 right-0 z-[70] flex items-stretch sm:items-center justify-center bg-[#121215]/75 sm:backdrop-blur-[3px] p-0 sm:p-4 overscroll-none"
      style={
        mobileViewport
          ? {
              top: `${mobileViewport.offsetTop}px`,
              height: `${mobileViewport.height}px`,
            }
          : { top: 0, bottom: 0 }
      }
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="w-full max-w-4xl h-full sm:h-[90dvh] sm:max-h-[860px] rounded-none sm:rounded-3xl bg-[#FAF9F7] border-0 sm:border sm:border-[#E5E3DD] shadow-2xl flex flex-col overflow-hidden min-h-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Studio Header */}
        <div className="bg-[#1A1A1E] text-white px-3 sm:px-6 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2.5 sm:py-4 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br from-[#DFB88C] to-[#8E6742] flex items-center justify-center shrink-0 shadow-md">
              <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <h3 className="text-xs sm:text-base font-bold truncate">
                  استوديو التصميم — Gemini AI
                </h3>
                <span className="hidden xs:inline-block sm:inline-block text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-white/10 text-[#DFB88C] shrink-0">
                  {modelContext.sku || 'موديل جديد'}
                </span>
              </div>
              <p className="text-[11px] text-[#B4B2AA] truncate mt-0.5">
                {modelContext.modelName}
                {modelContext.category ? ` • ${modelContext.category}` : ''}
                <span className="hidden sm:inline">
                  {' '}
                  • صمّم بالمحادثة واستخرج الصورة للطباعة في إذن التسليم
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setErrorMsg(null);
                  setSavedImageId(null);
                  setSavedProviderLabel(null);
                }}
                title="بدء محادثة تصميم جديدة"
                aria-label="بدء محادثة تصميم جديدة"
                className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold min-h-[36px] min-w-[36px] px-2 sm:px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-[#E5E3DD] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">جلسة جديدة</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              title="إعدادات اتصال Gemini API و Google Drive"
              aria-label="إعدادات اتصال Gemini API و Google Drive"
              className={`inline-flex items-center justify-center gap-1.5 text-[11px] font-semibold min-h-[36px] min-w-[36px] px-2 sm:px-2.5 py-1.5 rounded-xl border transition-colors cursor-pointer ${
                showSettings
                  ? 'bg-[#A67C52] border-[#BD956D] text-white'
                  : 'bg-white/10 border-white/15 text-[#DFB88C] hover:bg-white/15'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span className="hidden md:inline">
                {hasLocalKey ? 'مفتاح مباشر' : 'إعدادات Gemini و Drive'}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق الاستوديو"
              className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] p-2 rounded-xl text-[#B4B2AA] hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Collapsible Gemini API & Google Drive Storage Settings Drawer */}
        {showSettings && (
          <form
            onSubmit={handleSaveSettings}
            className="bg-[#FBF8F4] border-b border-[#E6D5C3] px-3 sm:px-6 py-3 space-y-2.5 shrink-0 max-h-[55%] overflow-y-auto overscroll-y-contain touch-pan-y"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#1A1A1E]">
                <KeyRound className="w-4 h-4 text-[#A67C52] shrink-0" />
                <span>إعدادات Gemini AI وتخزين الصور على Google Drive</span>
              </div>
              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-[#8E6742] hover:underline"
              >
                <span>Google AI Studio</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-6">
                <label className="block text-[11px] font-semibold text-[#4B4A46] mb-1">
                  مفتاح Gemini API مباشر (اتركه فارغاً لاستخدام Supabase Secrets المشترك)
                </label>
                <input
                  type="password"
                  dir="ltr"
                  value={apiKeyDraft}
                  onChange={(e) => setApiKeyDraft(e.target.value)}
                  placeholder="AIzaSy... (اختياري)"
                  className="w-full rounded-xl border border-[#E5E3DD] bg-white px-3 py-2 text-base sm:text-xs text-left focus:outline-none focus:border-[#A67C52]"
                />
              </div>
              <div className="sm:col-span-6">
                <label className="block text-[11px] font-semibold text-[#4B4A46] mb-1">
                  نموذج توليد الصور (Gemini Image Model)
                </label>
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="w-full rounded-xl border border-[#E5E3DD] bg-white px-3 py-2 text-base sm:text-xs font-semibold focus:outline-none focus:border-[#A67C52]"
                >
                  {GEMINI_IMAGE_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-6">
                <label className="block text-[11px] font-semibold text-[#4B4A46] mb-1">
                  رابط Google Drive Web App (اختياري — اتركه فارغاً لاستخدام Supabase Secret المشترك)
                </label>
                <input
                  type="url"
                  dir="ltr"
                  value={driveUrlDraft}
                  onChange={(e) => setDriveUrlDraft(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full rounded-xl border border-[#E5E3DD] bg-white px-3 py-2 text-base sm:text-xs text-left focus:outline-none focus:border-[#A67C52]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="block text-[11px] font-semibold text-[#4B4A46] mb-1">
                  كلمة سر رفع Google Drive (UPLOAD_SECRET)
                </label>
                <input
                  type="password"
                  dir="ltr"
                  value={driveSecretDraft}
                  onChange={(e) => setDriveSecretDraft(e.target.value)}
                  placeholder="اختياري مع الرابط المباشر"
                  className="w-full rounded-xl border border-[#E5E3DD] bg-white px-3 py-2 text-base sm:text-xs text-left focus:outline-none focus:border-[#A67C52]"
                />
              </div>
              <div className="sm:col-span-2 flex items-end">
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#1A1A1E] hover:bg-[#2E2E35] text-white text-xs font-bold py-2.5 sm:py-2 px-3 cursor-pointer"
                >
                  حفظ الإعداد
                </button>
              </div>
            </div>

            {settingsSavedMsg && (
              <div className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{settingsSavedMsg}</span>
              </div>
            )}
          </form>
        )}

        {/* Style Mode Selector Bar — single smooth horizontal row on mobile */}
        <div className="bg-white border-b border-[#E5E3DD] px-3 sm:px-6 py-2 flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar shrink-0 touch-pan-x">
          <span className="hidden sm:inline text-[11px] font-bold text-[#6E6C66] ml-1 shrink-0">
            أسلوب الإخراج:
          </span>
          {STYLE_MODES.map((m) => {
            const Icon = m.icon;
            const active = styleMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setStyleMode(m.id)}
                title={m.desc}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#1A1A1E] text-[#DFB88C] border-[#1A1A1E] shadow-sm'
                    : 'bg-[#FAF9F7] text-[#4B4A46] border-[#E5E3DD] hover:border-[#A67C52]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{m.label}</span>
              </button>
            );
          })}
        </div>

        {/* Chat Conversation Area — strictly contained scroll */}
        <div
          ref={chatScrollRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain touch-pan-y px-3 sm:px-6 py-3 sm:py-4 space-y-3 sm:space-y-4 [-webkit-overflow-scrolling:touch]"
        >
          {/* Empty Welcome State */}
          {messages.length === 0 && (
            <div className="space-y-3 sm:space-y-4">
              <div className="rounded-2xl bg-white border border-[#E5E3DD] p-3.5 sm:p-5 flex flex-col sm:flex-row items-start gap-3 sm:gap-4">
                {currentDesignImageUrl ? (
                  <div className="w-full sm:w-44 shrink-0 space-y-2">
                    <div className="relative rounded-xl overflow-hidden border border-[#E5E3DD] bg-[#FAF9F7] aspect-[16/10] sm:aspect-square">
                      <img
                        src={currentDesignImageUrl}
                        referrerPolicy="no-referrer"
                        alt={modelContext.modelName}
                        className="w-full h-full object-contain bg-white"
                      />
                      <span className="absolute top-1.5 right-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-600 text-white shadow">
                        التصميم المحفوظ
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleUseExistingAsReference(
                          currentDesignImageUrl,
                          'التصميم المحفوظ حالياً'
                        )
                      }
                      className="w-full inline-flex items-center justify-center gap-1.5 text-xs sm:text-[11px] font-bold px-2.5 py-2 sm:py-1.5 rounded-xl bg-[#F6EFE7] hover:bg-[#EDE0D1] text-[#8E6742] cursor-pointer"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>عدّل على التصميم الحالي</span>
                    </button>
                  </div>
                ) : (
                  <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-[#F6EFE7] to-[#EDE0D1] border border-[#E6D5C3] flex items-center justify-center shrink-0">
                    <Wand2 className="w-5 h-5 sm:w-6 sm:h-6 text-[#A67C52]" />
                  </div>
                )}

                <div className="space-y-1.5 sm:space-y-2 min-w-0 flex-1">
                  <h4 className="text-xs sm:text-sm font-bold text-[#1A1A1E]">
                    ابدأ محادثة تصميم الموديل أو الباترون مع Gemini AI
                  </h4>
                  <p className="text-[11px] sm:text-xs text-[#6E6C66] leading-relaxed">
                    اشرح فكرة الموديل أو القصّة بالعربي (أو أرفق اسكتش ورقي). سيقوم Gemini بتوليد
                    التصميم والتعديل عليه معك، وبنقرة واحدة تحفظ الصورة داخل الموديل لتُطبع تلقائياً
                    مع <strong>إذن التسليم للورشة</strong>.
                  </p>
                  {modelContext.fabrics.length > 0 && (
                    <div className="text-[11px] text-[#7B5836] bg-[#FBF8F4] border border-[#E6D5C3] rounded-xl px-3 py-1.5 break-words">
                      <strong>خامات البطاقة المرتبطة تلقائياً:</strong>{' '}
                      {modelContext.fabrics.join('، ')}
                      {modelContext.trims.length > 0
                        ? ` • الكلف: ${modelContext.trims.join('، ')}`
                        : ''}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-bold text-[#6E6C66]">
                  أفكار سريعة للبدء (اضغط للإرسال فوراً):
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {quickPrompts.map((qp, idx) => (
                    <button
                      key={idx}
                      type="button"
                      disabled={generating}
                      onClick={() => void handleSend(qp)}
                      className="text-right rounded-xl bg-white hover:bg-[#FBF8F4] active:bg-[#F6EFE7] border border-[#E5E3DD] hover:border-[#A67C52] px-3 py-2.5 text-xs text-[#1A1A1E] leading-relaxed transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <span className="text-[#A67C52] font-bold ml-1">✦</span>
                      {qp}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Chat Turns */}
          {messages.map((turn) => {
            const isUser = turn.role === 'user';
            const isSavingThis = savingImageId === turn.id;
            const isSavedThis = savedImageId === turn.id;

            return (
              <div
                key={turn.id}
                className={`flex ${isUser ? 'justify-start' : 'justify-end'}`}
              >
                <div
                  className={`max-w-[94%] sm:max-w-[82%] rounded-2xl p-3 sm:p-4 space-y-2.5 sm:space-y-3 shadow-xs min-w-0 ${
                    isUser
                      ? 'bg-[#1A1A1E] text-white'
                      : 'bg-white border border-[#E5E3DD] text-[#1A1A1E]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                    <span
                      className={`font-bold inline-flex items-center gap-1 ${
                        isUser ? 'text-[#DFB88C]' : 'text-[#8E6742]'
                      }`}
                    >
                      {isUser ? 'المصمم (أنت)' : 'Gemini AI — مصمم DressCode'}
                    </span>
                    <span className={isUser ? 'text-[#9C9990]' : 'text-[#8E8C84]'}>
                      {turn.createdAt}
                      {turn.modelUsed ? ` • ${turn.modelUsed}` : ''}
                    </span>
                  </div>

                  {turn.text && (
                    <div
                      className={`text-xs sm:text-sm leading-relaxed space-y-1 break-words ${
                        isUser ? 'text-white/95' : 'text-[#2C2C32]'
                      }`}
                    >
                      {turn.text.split('\n').map((line, lineIdx) => {
                        const trimmed = line.trim();
                        if (!trimmed) return <div key={lineIdx} className="h-1" />;
                        const isBullet = /^[*-]\s+/.test(trimmed);
                        const body = isBullet ? trimmed.replace(/^[*-]\s+/, '') : line;
                        const segments = body.split(/(\*\*[^*]+\*\*)/g);
                        return (
                          <p key={lineIdx} className={isBullet ? 'pr-3 relative' : undefined}>
                            {isBullet && (
                              <span className="absolute right-0 text-[#A67C52] font-bold">•</span>
                            )}
                            {segments.map((seg, segIdx) =>
                              seg.startsWith('**') && seg.endsWith('**') ? (
                                <strong key={segIdx} className="font-bold">
                                  {seg.slice(2, -2)}
                                </strong>
                              ) : (
                                <React.Fragment key={segIdx}>{seg}</React.Fragment>
                              )
                            )}
                          </p>
                        );
                      })}
                    </div>
                  )}

                  {turn.imageDataUrl && (
                    <div className="space-y-2.5">
                      <div className="relative group rounded-xl overflow-hidden border border-[#E5E3DD] bg-white">
                        <img
                          src={turn.imageDataUrl}
                          alt="تصميم الموديل"
                          className="w-full max-h-[50dvh] sm:max-h-[420px] object-contain mx-auto bg-white cursor-zoom-in"
                          onClick={() => setLightboxUrl(turn.imageDataUrl || null)}
                        />
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(turn.imageDataUrl || null)}
                          aria-label="تكبير الصورة"
                          className="absolute top-2 left-2 p-2 sm:p-1.5 rounded-lg bg-[#1A1A1E]/75 hover:bg-[#1A1A1E] text-white opacity-95 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                        >
                          <Maximize2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {!isUser && (
                        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            disabled={isSavingThis}
                            onClick={() => void handleSaveTurnToModel(turn)}
                            className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                              isSavedThis
                                ? 'bg-emerald-600 text-white'
                                : 'bg-[#A67C52] hover:bg-[#8E6742] text-white'
                            }`}
                          >
                            {isSavingThis ? (
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            ) : isSavedThis ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {isSavingThis
                                ? 'جاري رفع وحفظ التصميم...'
                                : isSavedThis
                                ? savedProviderLabel || 'تم اعتماد وحفظ التصميم في الموديل ✓'
                                : 'اعتماد وحفظ التصميم في الموديل'}
                            </span>
                          </button>

                          <div className="flex items-center gap-2 sm:contents">
                            <button
                              type="button"
                              onClick={() =>
                                void handleUseExistingAsReference(
                                  turn.imageDataUrl!,
                                  'تعديل على هذا التصميم'
                                )
                              }
                              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[#E5E3DD] bg-[#FAF9F7] hover:bg-[#F3EFE8] text-[#1A1A1E] cursor-pointer"
                            >
                              <Wand2 className="w-3.5 h-3.5 text-[#A67C52]" />
                              <span>عدّل على هذه الصورة</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleDownloadImage(turn.imageDataUrl!, 'ai_design')}
                              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[#E5E3DD] bg-white hover:bg-[#FAF9F7] text-[#4B4A46] cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>تحميل</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {generating && (
            <div className="flex justify-end">
              <div className="rounded-2xl bg-white border border-[#E6D5C3] px-3.5 sm:px-4 py-3 flex items-center gap-3 text-xs font-semibold text-[#7B5836] shadow-xs max-w-[94%]">
                <RefreshCw className="w-4 h-4 text-[#A67C52] animate-spin shrink-0" />
                <div>
                  <div>جاري تصميم الموديل وتوليد الصورة عبر Gemini AI...</div>
                  <div className="text-[10px] text-[#8E8C84] font-normal mt-0.5">
                    عادةً يستغرق من 6 إلى 15 ثانية حسب تفاصيل الباترون
                  </div>
                </div>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2.5 text-xs font-semibold text-red-700 flex items-start gap-2 leading-relaxed break-words">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Bottom Prompt Composer */}
        <div className="bg-white border-t border-[#E5E3DD] px-3 sm:px-6 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:py-3 space-y-2 shrink-0">
          {attachedImage && (
            <div className="flex items-center justify-between sm:inline-flex gap-2.5 rounded-xl bg-[#FBF8F4] border border-[#E6D5C3] px-2.5 py-1.5 max-w-full">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={attachedImage.dataUrl}
                  alt="مرجع مرفق"
                  className="w-9 h-9 sm:w-10 sm:h-10 rounded-lg object-cover border border-[#E5E3DD] bg-white shrink-0"
                />
                <div className="text-[11px] min-w-0">
                  <div className="font-bold text-[#1A1A1E] truncate">
                    {attachedImage.label}
                  </div>
                  <div className="text-[#8E6742] truncate">مرجع للتصميم / التعديل</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAttachedImage(null)}
                aria-label="إزالة الصورة المرفقة"
                className="p-1.5 text-[#9C9990] hover:text-red-600 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-1.5 sm:gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleAttachFile(file);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              disabled={generating}
              onClick={() => fileInputRef.current?.click()}
              title="إرفاق اسكتش أو صورة مرجعية من جهازك"
              aria-label="إرفاق اسكتش أو صورة مرجعية"
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] hover:bg-[#F3EFE8] text-[#4B4A46] hover:text-[#8E6742] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <textarea
              rows={2}
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
              onPaste={(e) => void handlePaste(e)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="اكتب وصف الموديل أو التعديل المطلوب (أو أرفق اسكتش)..."
              className="flex-1 min-w-0 min-h-[42px] max-h-[112px] resize-none rounded-xl border border-[#E5E3DD] bg-[#FAF9F7] px-3 py-2 text-base sm:text-sm leading-snug focus:outline-none focus:border-[#A67C52] focus:bg-white"
            />

            <button
              type="button"
              disabled={generating || (!promptInput.trim() && !attachedImage)}
              onClick={() => void handleSend()}
              aria-label="توليد التصميم"
              className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1A1A1E] hover:bg-[#2E2E35] text-white text-xs sm:text-sm font-bold px-3 sm:px-4 py-2.5 transition-colors cursor-pointer shrink-0 disabled:opacity-45"
            >
              {generating ? (
                <RefreshCw className="w-4 h-4 animate-spin text-[#BD956D]" />
              ) : (
                <Send className="w-4 h-4 text-[#BD956D]" />
              )}
              <span className="hidden sm:inline">توليد التصميم</span>
            </button>
          </div>

          <div className="hidden sm:flex flex-wrap items-center justify-between gap-2 text-[10px] text-[#8E8C84]">
            <span>
              نصيحة: بعد حفظ الصورة في الموديل ستظهر تلقائياً للطباعة داخل «إذن التسليم للورشة».
            </span>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 text-[#8E6742] font-semibold hover:underline cursor-pointer"
            >
              <ImagePlus className="w-3 h-3" />
              <span>إرفاق اسكتش مرجعي</span>
            </button>
          </div>
        </div>
      </div>

      {/* Fullscreen Image Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[80] bg-black/90 flex items-center justify-center p-3 sm:p-4 overscroll-none touch-none"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxUrl(null);
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxUrl(null);
            }}
            aria-label="إغلاق المعاينة"
            className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="معاينة التصميم بالحجم الكامل"
            className="max-w-full max-h-[85dvh] rounded-2xl bg-white shadow-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalMarkup, document.body) : modalMarkup;
};
