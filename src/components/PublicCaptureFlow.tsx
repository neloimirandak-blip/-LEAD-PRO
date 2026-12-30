import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Lock,
} from 'lucide-react';
import {
  EMAIL_REGEX,
  isValidPhone,
  type PublicCampaignPayload,
  type QuestionnaireQuestionSnapshot,
} from '../../shared/types.ts';
import { ApiError, apiFetch } from '../lib/api.ts';

interface PublicCaptureFlowProps {
  slug?: string;
  onNavigateAdmin: () => void;
}

interface DraftState {
  versionId: string;
  currentStep: number;
  answers: Record<string, string>;
  fullName: string;
  email: string;
  phone: string;
  idempotencyKey: string;
  startedAt: number;
}

interface SubmissionSuccess {
  shortCode: string;
  classification: string;
  redirectUrl: string | null;
  duplicate: boolean;
  message?: string;
}

function getDraftStorageKey(slug: string): string {
  return `leadpro_draft_${slug}`;
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `lp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function PublicCaptureFlow({ slug, onNavigateAdmin }: PublicCaptureFlowProps) {
  const [campaign, setCampaign] = useState<PublicCampaignPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [currentStep, setCurrentStep] = useState(0); // 0..questions.length-1 = questions, questions.length = contact form
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [websiteHoneypot, setWebsiteHoneypot] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeIdempotencyKey());
  const [startedAt, setStartedAt] = useState<number>(() => Date.now());

  const [stepError, setStepError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ fullName?: string; email?: string; phone?: string }>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<SubmissionSuccess | null>(null);
  const [redirectCountdown, setRedirectCountdown] = useState<number | null>(null);

  const autoAdvanceTimer = useRef<number | null>(null);

  const utmParams = useMemo(() => {
    const sp = new URLSearchParams(window.location.search);
    return {
      utmSource: sp.get('utm_source') || undefined,
      utmMedium: sp.get('utm_medium') || undefined,
      utmCampaign: sp.get('utm_campaign') || undefined,
      source: sp.get('source') || sp.get('utm_source') || undefined,
    };
  }, []);

  useEffect(() => {
    let active = true;
    const loadCampaign = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const endpoint = slug ? `/api/public/campaign/${encodeURIComponent(slug)}` : '/api/public/campaign';
        const data = await apiFetch<PublicCampaignPayload>(endpoint);
        if (!active) return;
        setCampaign(data);

        // Restore draft from sessionStorage if same version so visitors never lose progress on refresh
        try {
          const rawDraft = sessionStorage.getItem(getDraftStorageKey(data.product.slug));
          if (rawDraft) {
            const parsed = JSON.parse(rawDraft) as Partial<DraftState>;
            if (parsed.versionId === data.versionId) {
              if (parsed.answers && typeof parsed.answers === 'object') setAnswers(parsed.answers);
              if (typeof parsed.currentStep === 'number') {
                setCurrentStep(Math.min(Math.max(0, parsed.currentStep), data.questions.length));
              }
              if (typeof parsed.fullName === 'string') setFullName(parsed.fullName);
              if (typeof parsed.email === 'string') setEmail(parsed.email);
              if (typeof parsed.phone === 'string') setPhone(parsed.phone);
              if (typeof parsed.idempotencyKey === 'string') setIdempotencyKey(parsed.idempotencyKey);
              if (typeof parsed.startedAt === 'number') setStartedAt(parsed.startedAt);
            }
          }
        } catch {
          // ignore storage errors
        }
      } catch (err) {
        if (!active) return;
        setLoadError(err instanceof ApiError ? err.message : 'Não foi possível carregar o questionário.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadCampaign();
    return () => {
      active = false;
      if (autoAdvanceTimer.current) window.clearTimeout(autoAdvanceTimer.current);
    };
  }, [slug]);

  // Persist draft in sessionStorage on changes (cleared after confirmed server save)
  useEffect(() => {
    if (!campaign || success) return;
    try {
      const draft: DraftState = {
        versionId: campaign.versionId,
        currentStep,
        answers,
        fullName,
        email,
        phone,
        idempotencyKey,
        startedAt,
      };
      sessionStorage.setItem(getDraftStorageKey(campaign.product.slug), JSON.stringify(draft));
    } catch {
      // ignore storage errors
    }
  }, [campaign, currentStep, answers, fullName, email, phone, idempotencyKey, startedAt, success]);

  // Redirect countdown only after server confirmed save
  useEffect(() => {
    if (!success?.redirectUrl || redirectCountdown === null) return;
    if (redirectCountdown <= 0) {
      window.location.assign(success.redirectUrl);
      return;
    }
    const timer = window.setTimeout(() => {
      setRedirectCountdown((prev) => (prev === null ? null : prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [success, redirectCountdown]);

  const questions = campaign?.questions ?? [];
  const totalQuestions = questions.length;
  const isContactStep = currentStep >= totalQuestions;
  const currentQuestion: QuestionnaireQuestionSnapshot | undefined = !isContactStep ? questions[currentStep] : undefined;

  const progressPercent = useMemo(() => {
    if (totalQuestions === 0) return 0;
    if (success) return 100;
    const totalSteps = totalQuestions + 1;
    return Math.round(((currentStep + 1) / totalSteps) * 100);
  }, [currentStep, totalQuestions, success]);

  const handleSelectAutoAdvance = useCallback(
    (questionId: string, value: string, shouldAutoAdvance: boolean) => {
      setStepError(null);
      setAnswers((prev) => ({ ...prev, [questionId]: value }));
      if (autoAdvanceTimer.current) window.clearTimeout(autoAdvanceTimer.current);

      if (shouldAutoAdvance && currentStep < totalQuestions - 1) {
        autoAdvanceTimer.current = window.setTimeout(() => {
          setCurrentStep((prev) => Math.min(prev + 1, totalQuestions));
        }, 180);
      }
    },
    [currentStep, totalQuestions],
  );

  const handleNextQuestion = () => {
    if (!currentQuestion) return;
    const currentValue = (answers[currentQuestion.id] || '').trim();
    if (currentQuestion.isRequired && !currentValue) {
      setStepError('Por favor seleccione ou escreva uma resposta para continuar.');
      return;
    }
    setStepError(null);
    setCurrentStep((prev) => Math.min(prev + 1, totalQuestions));
  };

  const handleBack = () => {
    setStepError(null);
    setSubmitError(null);
    if (autoAdvanceTimer.current) window.clearTimeout(autoAdvanceTimer.current);
    setCurrentStep((prev) => Math.max(0, prev - 1));
  };

  const validateContactFields = (): boolean => {
    const errors: { fullName?: string; email?: string; phone?: string } = {};
    const nameClean = fullName.trim();
    const emailClean = email.trim();
    const phoneClean = phone.trim();

    if (nameClean.length < 4 || nameClean.split(/\s+/).length < 2) {
      errors.fullName = 'Indique o seu nome e apelido.';
    }
    if (!EMAIL_REGEX.test(emailClean)) {
      errors.email = 'Indique um endereço de e-mail válido.';
    }
    if (!isValidPhone(phoneClean)) {
      errors.phone = 'Indique um telefone angolano ou internacional válido (ex: +244 923 456 789).';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campaign || submitting) return;
    if (!validateContactFields()) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const response = await apiFetch<{
        confirmed: boolean;
        leadId: string;
        shortCode: string;
        classification: string;
        redirectUrl: string | null;
        duplicate: boolean;
        message?: string;
      }>('/api/public/leads', {
        method: 'POST',
        body: JSON.stringify({
          productSlug: campaign.product.slug,
          versionId: campaign.versionId,
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          answers,
          idempotencyKey,
          website: websiteHoneypot,
          startedAt,
          ...utmParams,
        }),
      });

      if (!response.confirmed) {
        throw new Error('A gravação não foi confirmada pelo servidor.');
      }

      // Clear draft only AFTER server confirms storage
      try {
        sessionStorage.removeItem(getDraftStorageKey(campaign.product.slug));
      } catch {
        // ignore
      }

      setSuccess({
        shortCode: response.shortCode,
        classification: response.classification,
        redirectUrl: response.redirectUrl,
        duplicate: response.duplicate,
        message: response.message,
      });

      if (response.redirectUrl) {
        setRedirectCountdown(2);
      }
    } catch (err) {
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível concluir o registo devido a uma falha temporária de ligação. Os seus dados estão preservados — por favor tente novamente.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetFlow = () => {
    if (campaign) {
      try {
        sessionStorage.removeItem(getDraftStorageKey(campaign.product.slug));
      } catch {
        // ignore
      }
    }
    setAnswers({});
    setFullName('');
    setEmail('');
    setPhone('');
    setFieldErrors({});
    setSubmitError(null);
    setStepError(null);
    setSuccess(null);
    setRedirectCountdown(null);
    setIdempotencyKey(makeIdempotencyKey());
    setStartedAt(Date.now());
    setCurrentStep(0);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Thin top progress rail */}
      <div className="h-1 w-full bg-slate-200">
        <div
          className="h-full bg-blue-600 transition-transform duration-300 ease-out origin-left"
          style={{ transform: `scaleX(${Math.max(0.05, progressPercent / 100)})` }}
        />
      </div>

      {/* Minimal Header */}
      <header className="w-full max-w-4xl mx-auto px-6 py-5 flex items-center justify-between gap-4">
        <a
          href="/"
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Lead Pro
        </a>
        {campaign && !success && (
          <div className="text-xs font-medium text-slate-500 whitespace-nowrap shrink-0 tabular-nums">
            {isContactStep ? 'Último passo' : `Pergunta ${currentStep + 1} de ${totalQuestions}`}
          </div>
        )}
      </header>

      {/* Main centered interactive capture card */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-8 sm:py-12">
        <div className="w-full max-w-2xl">
          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 sm:p-12 flex flex-col items-center justify-center gap-4 min-h-[340px]">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              <p className="text-sm text-slate-500">A preparar as perguntas...</p>
            </div>
          ) : loadError || !campaign ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 text-center space-y-5">
              <AlertCircle className="h-10 w-10 text-slate-400 mx-auto" strokeWidth={1.75} />
              <div className="space-y-2">
                <h1 className="text-xl font-semibold text-slate-900">
                  {loadError || 'Campanha indisponível'}
                </h1>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  Verifique se o endereço da campanha está correcto ou contacte o administrador.
                </p>
              </div>
              <button
                type="button"
                onClick={onNavigateAdmin}
                className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-medium rounded-lg bg-slate-900 text-white hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Aceder ao painel administrativo
              </button>
            </div>
          ) : success ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 text-center space-y-6 animate-step-in">
              <CheckCircle2 className="h-12 w-12 text-emerald-600 mx-auto" strokeWidth={1.75} />
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
                  {success.duplicate ? 'Registo confirmado' : 'Inscrição concluída com sucesso'}
                </h1>
                <p className="text-sm sm:text-base text-slate-600 max-w-md mx-auto leading-relaxed">
                  {success.message ||
                    'Os seus dados e respostas foram gravados com segurança. Obrigado por responder.'}
                </p>
              </div>

              <div className="inline-flex items-center gap-3 text-xs text-slate-500 font-mono tabular-nums">
                <span>Referência {success.shortCode}</span>
                <span aria-hidden="true">·</span>
                <span>{campaign.product.name}</span>
              </div>

              {success.redirectUrl ? (
                <div className="pt-2 space-y-4">
                  <p className="text-sm text-slate-700">
                    A redireccionar automaticamente para a página de apresentação
                    {redirectCountdown !== null && redirectCountdown > 0 ? ` em ${redirectCountdown}s...` : '...'}
                  </p>
                  <a
                    href={success.redirectUrl}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                  >
                    <span>Avançar agora</span>
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </div>
              ) : (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={resetFlow}
                    className="inline-flex items-center justify-center px-5 py-2.5 text-sm font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    Preencher novamente
                  </button>
                </div>
              )}
            </div>
          ) : !isContactStep && currentQuestion ? (
            <div
              key={currentQuestion.id}
              className="bg-white border border-slate-200 rounded-xl p-7 sm:p-12 space-y-8 animate-step-in"
            >
              {/* Step eyebrow with quiet product metadata */}
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                  <span>{campaign.product.name}</span>
                  <span aria-hidden="true">·</span>
                  <span>Etapa {currentStep + 1}</span>
                </div>
                {currentStep > 0 && (
                  <button
                    type="button"
                    onClick={handleBack}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Voltar</span>
                  </button>
                )}
              </div>

              {/* Question Prompt */}
              <h1 className="text-lg sm:text-xl font-semibold leading-relaxed tracking-tight text-slate-900 text-center max-w-xl mx-auto">
                {currentQuestion.prompt}
              </h1>

              {/* Answer controls by question type */}
              {currentQuestion.type === 'yes_no' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                  {[
                    { value: 'SIM', label: 'SIM' },
                    { value: 'NAO', label: 'NÃO' },
                  ].map((opt) => {
                    const selected = answers[currentQuestion.id] === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => handleSelectAutoAdvance(currentQuestion.id, opt.value, true)}
                        className={`min-h-[60px] px-6 py-4 rounded-lg border text-base font-semibold tracking-wide transition-all duration-150 cursor-pointer flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                          selected
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-white border-slate-300 text-slate-900 hover:border-blue-600 hover:bg-blue-50/40'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {currentQuestion.type === 'scale' && (() => {
                const min = currentQuestion.scaleMin ?? 0;
                const max = currentQuestion.scaleMax ?? 10;
                const numbers = Array.from({ length: max - min + 1 }, (_, i) => min + i);
                return (
                  <div className="space-y-4 pt-1">
                    <div className="grid grid-cols-6 sm:grid-cols-11 gap-2">
                      {numbers.map((num) => {
                        const selected = answers[currentQuestion.id] === String(num);
                        return (
                          <button
                            key={num}
                            type="button"
                            onClick={() => handleSelectAutoAdvance(currentQuestion.id, String(num), false)}
                            aria-label={`Nota ${num}`}
                            className={`h-12 rounded-lg border text-sm font-semibold tabular-nums font-mono transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                              selected
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'bg-white border-slate-300 text-slate-800 hover:border-blue-600 hover:bg-blue-50/40'
                            }`}
                          >
                            {num}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>{min} — Pouco importante</span>
                      <span>{max} — Muito importante</span>
                    </div>
                  </div>
                );
              })()}

              {currentQuestion.type === 'multiple_choice' && (
                <div className="space-y-2.5 pt-1">
                  {currentQuestion.options.map((opt) => {
                    const selected = answers[currentQuestion.id] === opt.value;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectAutoAdvance(currentQuestion.id, opt.value, currentStep < totalQuestions - 1)}
                        className={`w-full min-h-[52px] px-5 py-3.5 rounded-lg border text-left text-[15px] font-medium transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                          selected
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-white border-slate-300 text-slate-900 hover:border-blue-600 hover:bg-blue-50/40'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {currentQuestion.type === 'short_text' && (
                <input
                  type="text"
                  value={answers[currentQuestion.id] || ''}
                  onChange={(e) => {
                    setStepError(null);
                    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }));
                  }}
                  placeholder="Escreva a sua resposta..."
                  className="w-full h-12 px-4 rounded-lg border border-slate-300 bg-white text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              )}

              {currentQuestion.type === 'long_text' && (
                <textarea
                  rows={4}
                  value={answers[currentQuestion.id] || ''}
                  onChange={(e) => {
                    setStepError(null);
                    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: e.target.value }));
                  }}
                  placeholder="Escreva os detalhes da sua resposta..."
                  className="w-full p-4 rounded-lg border border-slate-300 bg-white text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 resize-y"
                />
              )}

              {stepError && (
                <p role="alert" className="text-sm text-red-700 flex items-center justify-center gap-2 text-center">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{stepError}</span>
                </p>
              )}

              {/* Show explicit CONTINUAR button on scale/text/final question (and allow manual advance on others if already answered) */}
              {(currentQuestion.type === 'scale' ||
                currentQuestion.type === 'short_text' ||
                currentQuestion.type === 'long_text' ||
                currentStep === totalQuestions - 1 ||
                Boolean(answers[currentQuestion.id])) && (
                <div className="pt-2 flex justify-center">
                  <button
                    type="button"
                    onClick={handleNextQuestion}
                    className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 px-8 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-semibold tracking-wide hover:bg-blue-600 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>CONTINUAR</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              noValidate
              className="bg-white border border-slate-200 rounded-xl p-7 sm:p-12 space-y-6 animate-step-in"
            >
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                  <span>{campaign.product.name}</span>
                  <span aria-hidden="true">·</span>
                  <span>Dados de contacto</span>
                </div>
                <button
                  type="button"
                  onClick={handleBack}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Voltar</span>
                </button>
              </div>

              <div className="space-y-1.5 text-center">
                <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-slate-900">
                  Onde devemos enviar a sua solução?
                </h1>
                <p className="text-sm text-slate-500">
                  Preencha os seus dados para concluir e avançar imediatamente.
                </p>
              </div>

              {/* Honeypot anti-spam field */}
              <div className="hidden" aria-hidden="true">
                <label htmlFor="lp-website">Website</label>
                <input
                  id="lp-website"
                  name="website"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={websiteHoneypot}
                  onChange={(e) => setWebsiteHoneypot(e.target.value)}
                />
              </div>

              <div className="space-y-4 pt-1">
                <div className="space-y-1.5">
                  <label htmlFor="lead-name" className="block text-sm font-medium text-slate-800">
                    Nome completo
                  </label>
                  <input
                    id="lead-name"
                    type="text"
                    required
                    autoComplete="name"
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (fieldErrors.fullName) setFieldErrors((p) => ({ ...p, fullName: undefined }));
                    }}
                    placeholder="Ex: João Manuel da Silva"
                    className={`w-full h-12 px-4 rounded-lg border bg-white text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                      fieldErrors.fullName
                        ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                        : 'border-slate-300 focus:border-blue-600 focus:ring-blue-600/15'
                    }`}
                  />
                  {fieldErrors.fullName && (
                    <p className="text-xs text-red-700">{fieldErrors.fullName}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="lead-email" className="block text-sm font-medium text-slate-800">
                    Endereço de e-mail
                  </label>
                  <input
                    id="lead-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
                    }}
                    placeholder="nome@exemplo.com"
                    className={`w-full h-12 px-4 rounded-lg border bg-white text-[15px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                      fieldErrors.email
                        ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                        : 'border-slate-300 focus:border-blue-600 focus:ring-blue-600/15'
                    }`}
                  />
                  {fieldErrors.email && (
                    <p className="text-xs text-red-700">{fieldErrors.email}</p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="lead-phone" className="block text-sm font-medium text-slate-800">
                    Número de telefone
                  </label>
                  <input
                    id="lead-phone"
                    type="tel"
                    required
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: undefined }));
                    }}
                    placeholder="+244 923 456 789"
                    className={`w-full h-12 px-4 rounded-lg border bg-white text-[15px] font-mono tabular-nums text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                      fieldErrors.phone
                        ? 'border-red-500 focus:border-red-600 focus:ring-red-500/15'
                        : 'border-slate-300 focus:border-blue-600 focus:ring-blue-600/15'
                    }`}
                  />
                  <p className="text-xs text-slate-500">
                    Aceita números angolanos (+244 ou 9XX XXX XXX) e internacionais.
                  </p>
                  {fieldErrors.phone && (
                    <p className="text-xs text-red-700">{fieldErrors.phone}</p>
                  )}
                </div>
              </div>

              {submitError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800 flex items-start gap-2.5"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              <div className="pt-2 space-y-3">
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[50px] inline-flex items-center justify-center gap-2 px-8 py-3 rounded-lg bg-blue-600 text-white text-sm font-semibold tracking-wide hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed transition-colors cursor-pointer"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>A validar e guardar...</span>
                    </>
                  ) : (
                    <>
                      <span>CONTINUAR</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
                <p className="text-xs text-slate-500 text-center flex items-center justify-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>Os seus dados estão protegidos e não serão partilhados com terceiros.</span>
                </p>
              </div>
            </form>
          )}
        </div>
      </main>

      {/* Quiet minimal footer */}
      <footer className="w-full max-w-4xl mx-auto px-6 py-5 flex items-center justify-between gap-4 text-xs text-slate-500">
        <span>Lead Pro</span>
        <button
          type="button"
          onClick={onNavigateAdmin}
          className="hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
        >
          Área do administrador
        </button>
      </footer>
    </div>
  );
}
