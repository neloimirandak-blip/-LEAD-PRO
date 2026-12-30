import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Loader2,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import type { ProductWithStats, Question, QuestionOption, QuestionType } from '../../../shared/types.ts';
import { ApiError, apiFetch } from '../../lib/api.ts';

interface QuestionsBuilderViewProps {
  products: ProductWithStats[];
  initialScope?: string; // 'GLOBAL' | productId
  onRefreshProducts: () => Promise<void>;
}

interface EditableQuestion {
  id?: string;
  prompt: string;
  type: QuestionType;
  orderIndex: number;
  isActive: boolean;
  isRequired: boolean;
  scaleMin: number;
  scaleMax: number;
  roleKey: Question['roleKey'];
  options: Array<{ id?: string; label: string; value?: string }>;
}

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  yes_no: 'Sim ou Não',
  scale: 'Escala numérica',
  multiple_choice: 'Escolha múltipla',
  short_text: 'Resposta curta',
  long_text: 'Resposta longa',
};

export function QuestionsBuilderView({
  products,
  initialScope = 'GLOBAL',
  onRefreshProducts,
}: QuestionsBuilderViewProps) {
  const [scope, setScope] = useState<string>(initialScope);
  const [questions, setQuestions] = useState<EditableQuestion[]>([]);
  const [usingGlobal, setUsingGlobal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setScope(initialScope);
  }, [initialScope]);

  const loadQuestions = useCallback(async () => {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{
        scope: string;
        usingGlobalQuestions: boolean;
        questions: Array<Question & { options: QuestionOption[] }>;
      }>(`/api/admin/questions?productId=${encodeURIComponent(scope)}`);

      setUsingGlobal(res.usingGlobalQuestions);
      setQuestions(
        res.questions.map((q, idx) => ({
          id: q.id,
          prompt: q.prompt,
          type: q.type,
          orderIndex: idx + 1,
          isActive: q.isActive,
          isRequired: q.isRequired,
          scaleMin: q.scaleMin,
          scaleMax: q.scaleMax,
          roleKey: q.roleKey ?? null,
          options: q.options.map((o) => ({ id: o.id, label: o.label, value: o.value })),
        })),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar perguntas.');
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    loadQuestions();
  }, [loadQuestions]);

  const moveQuestion = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= questions.length) return;
    setQuestions((prev) => {
      const copy = [...prev];
      [copy[index], copy[target]] = [copy[target], copy[index]];
      return copy.map((q, i) => ({ ...q, orderIndex: i + 1 }));
    });
  };

  const addQuestion = () => {
    setUsingGlobal(false);
    setQuestions((prev) => [
      ...prev,
      {
        prompt: 'Nova pergunta de qualificação',
        type: 'short_text',
        orderIndex: prev.length + 1,
        isActive: true,
        isRequired: true,
        scaleMin: 0,
        scaleMax: 10,
        roleKey: null,
        options: [],
      },
    ]);
  };

  const removeQuestion = (index: number) => {
    setUsingGlobal(false);
    setQuestions((prev) => prev.filter((_, i) => i !== index).map((q, i) => ({ ...q, orderIndex: i + 1 })));
  };

  const updateQuestion = (index: number, patch: Partial<EditableQuestion>) => {
    setUsingGlobal(false);
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{ version?: { versionNumber: number } }>('/api/admin/questions', {
        method: 'PUT',
        body: JSON.stringify({
          productId: scope === 'GLOBAL' ? null : scope,
          questions: questions.map((q, idx) => ({
            ...q,
            orderIndex: idx + 1,
          })),
        }),
      });
      setMessage(
        res.version
          ? `Nova versão v${res.version.versionNumber} publicada. As respostas históricas dos leads anteriores permanecem intactas.`
          : 'Perguntas actualizadas com sucesso.',
      );
      await onRefreshProducts();
      await loadQuestions();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao guardar perguntas.');
    } finally {
      setSaving(false);
    }
  };

  const handleUseGlobal = async () => {
    if (scope === 'GLOBAL') return;
    setSaving(true);
    setError(null);
    try {
      await apiFetch('/api/admin/questions', {
        method: 'PUT',
        body: JSON.stringify({ productId: scope, useGlobalQuestions: true, questions: [] }),
      });
      setMessage('Este produto voltou a utilizar as perguntas globais.');
      await onRefreshProducts();
      await loadQuestions();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao restaurar perguntas globais.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Construtor de perguntas</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Cada alteração gera uma nova versão do questionário sem modificar respostas antigas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={addQuestion}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Adicionar pergunta</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>Publicar nova versão</span>
          </button>
        </div>
      </div>

      {/* Scope Selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">Aplicar a:</label>
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-blue-600"
          >
            <option value="GLOBAL">Perguntas globais (padrão)</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                Produto: {p.name}
              </option>
            ))}
          </select>
        </div>
        {scope !== 'GLOBAL' && !usingGlobal && (
          <button
            type="button"
            onClick={handleUseGlobal}
            className="text-xs font-medium text-blue-600 hover:underline cursor-pointer"
          >
            Voltar a usar perguntas globais
          </button>
        )}
        {scope !== 'GLOBAL' && usingGlobal && (
          <span className="text-xs text-slate-500">
            A herdar perguntas globais (editar cria uma versão própria deste produto).
          </span>
        )}
      </div>

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {message && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-14 flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
        </div>
      ) : (
        <div className="space-y-4">
          {questions.map((q, index) => (
            <div key={q.id || `new-${index}`} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    Pergunta {index + 1}
                  </span>
                  {q.roleKey && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-blue-700">
                        {q.roleKey === 'q1_priority'
                          ? 'Critério 1 (Prioridade)'
                          : q.roleKey === 'q2_invest'
                          ? 'Critério 2 (Investimento)'
                          : 'Critério 3 (Nota)'}
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={() => moveQuestion(index, -1)}
                    className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                    aria-label="Mover para cima"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={index === questions.length - 1}
                    onClick={() => moveQuestion(index, 1)}
                    className="p-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30 cursor-pointer"
                    aria-label="Mover para baixo"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeQuestion(index)}
                    className="p-1.5 rounded border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer ml-1"
                    aria-label="Eliminar pergunta"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-600">Texto da pergunta</label>
                <input
                  type="text"
                  value={q.prompt}
                  onChange={(e) => updateQuestion(index, { prompt: e.target.value })}
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600">Tipo de resposta</label>
                  <select
                    value={q.type}
                    onChange={(e) => {
                      const nextType = e.target.value as QuestionType;
                      updateQuestion(index, {
                        type: nextType,
                        options:
                          nextType === 'multiple_choice' && q.options.length === 0
                            ? [{ label: 'Opção 1' }, { label: 'Opção 2' }]
                            : q.options,
                      });
                    }}
                    className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800"
                  >
                    {Object.entries(QUESTION_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600">Papel na qualificação</label>
                  <select
                    value={q.roleKey || ''}
                    onChange={(e) =>
                      updateQuestion(index, {
                        roleKey: (e.target.value || null) as Question['roleKey'],
                      })
                    }
                    className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800"
                  >
                    <option value="">Pergunta informativa</option>
                    <option value="q1_priority">Pergunta 1 (Prioridade)</option>
                    <option value="q2_invest">Pergunta 2 (Investimento)</option>
                    <option value="q3_score">Pergunta 3 (Nota numérica)</option>
                  </select>
                </div>

                <div className="flex items-center gap-4 h-9 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={q.isActive}
                      onChange={(e) => updateQuestion(index, { isActive: e.target.checked })}
                      className="rounded border-slate-300"
                    />
                    <span>Activa</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={q.isRequired}
                      onChange={(e) => updateQuestion(index, { isRequired: e.target.checked })}
                      className="rounded border-slate-300"
                    />
                    <span>Obrigatória</span>
                  </label>
                </div>
              </div>

              {q.type === 'scale' && (
                <div className="flex items-center gap-3 text-xs text-slate-700 pt-1">
                  <span>Intervalo:</span>
                  <input
                    type="number"
                    min={0}
                    max={9}
                    value={q.scaleMin}
                    onChange={(e) => updateQuestion(index, { scaleMin: Number(e.target.value) })}
                    className="w-16 h-8 px-2 rounded border border-slate-300 font-mono tabular-nums"
                  />
                  <span>até</span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={q.scaleMax}
                    onChange={(e) => updateQuestion(index, { scaleMax: Number(e.target.value) })}
                    className="w-16 h-8 px-2 rounded border border-slate-300 font-mono tabular-nums"
                  />
                </div>
              )}

              {q.type === 'multiple_choice' && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-600">Opções disponíveis</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateQuestion(index, {
                          options: [...q.options, { label: `Opção ${q.options.length + 1}` }],
                        })
                      }
                      className="text-xs font-medium text-blue-600 hover:underline cursor-pointer"
                    >
                      + Adicionar opção
                    </button>
                  </div>
                  <div className="space-y-2">
                    {q.options.map((opt, optIdx) => (
                      <div key={optIdx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={opt.label}
                          onChange={(e) => {
                            const next = [...q.options];
                            next[optIdx] = { ...next[optIdx], label: e.target.value };
                            updateQuestion(index, { options: next });
                          }}
                          className="flex-1 h-9 px-3 text-xs rounded-lg border border-slate-300"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion(index, {
                              options: q.options.filter((_, idx) => idx !== optIdx),
                            })
                          }
                          className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
