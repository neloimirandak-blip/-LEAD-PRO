import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  ProductWithStats,
  QualificationRule,
  RuleConsistencyReport,
} from '../../../shared/types.ts';
import { ApiError, apiFetch } from '../../lib/api.ts';

interface RulesBuilderViewProps {
  products: ProductWithStats[];
  initialScope?: string;
}

interface EditableRule {
  id?: string;
  categoryName: string;
  description: string;
  priority: number;
  isActive: boolean;
  color: QualificationRule['color'];
  q1Mode: QualificationRule['q1Mode'];
  q2Mode: QualificationRule['q2Mode'];
  comboMode: QualificationRule['comboMode'];
  scoreMin: number;
  scoreMax: number;
}

export function RulesBuilderView({ products, initialScope = 'GLOBAL' }: RulesBuilderViewProps) {
  const [scope, setScope] = useState(initialScope);
  const [rules, setRules] = useState<EditableRule[]>([]);
  const [consistency, setConsistency] = useState<RuleConsistencyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setScope(initialScope);
  }, [initialScope]);

  const loadRules = useCallback(async () => {
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{
        scope: string;
        rules: QualificationRule[];
        consistency: RuleConsistencyReport;
      }>(`/api/admin/rules?productId=${encodeURIComponent(scope)}`);

      setRules(
        res.rules.map((r, i) => ({
          id: r.id,
          categoryName: r.categoryName,
          description: r.description,
          priority: r.priority || i + 1,
          isActive: r.isActive,
          color: r.color,
          q1Mode: r.q1Mode,
          q2Mode: r.q2Mode,
          comboMode: r.comboMode,
          scoreMin: r.scoreMin,
          scoreMax: r.scoreMax,
        })),
      );
      setConsistency(res.consistency);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar regras de qualificação.');
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    loadRules();
  }, [loadRules]);

  const runValidation = async (targetRules: EditableRule[]) => {
    setValidating(true);
    try {
      const report = await apiFetch<RuleConsistencyReport>('/api/admin/rules/validate', {
        method: 'POST',
        body: JSON.stringify({ rules: targetRules }),
      });
      setConsistency(report);
    } catch {
      // ignore transient validation errors
    } finally {
      setValidating(false);
    }
  };

  const updateRule = (index: number, patch: Partial<EditableRule>) => {
    const next = rules.map((r, i) => (i === index ? { ...r, ...patch } : r));
    setRules(next);
    setMessage(null);
    setError(null);
  };

  const addCategoryRule = () => {
    setRules((prev) => [
      ...prev,
      {
        categoryName: 'NOVA CATEGORIA',
        description: 'Descreva quando esta classificação deve ser atribuída.',
        priority: prev.length + 1,
        isActive: false,
        color: 'violet',
        q1Mode: 'ANY',
        q2Mode: 'ANY',
        comboMode: 'exact',
        scoreMin: 0,
        scoreMax: 10,
      },
    ]);
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await apiFetch<{
        rules: QualificationRule[];
        consistency: RuleConsistencyReport;
        version: { versionNumber: number };
      }>('/api/admin/rules', {
        method: 'PUT',
        body: JSON.stringify({
          productId: scope === 'GLOBAL' ? null : scope,
          rules,
        }),
      });
      setConsistency(res.consistency);
      setMessage(
        `Regras guardadas e publicadas (Versão v${res.version.versionNumber}). Toda a avaliação ocorre exclusivamente no backend.`,
      );
      await loadRules();
    } catch (err) {
      if (err instanceof ApiError && err.data && typeof err.data === 'object' && 'consistency' in err.data) {
        setConsistency((err.data as { consistency: RuleConsistencyReport }).consistency);
      }
      setError(err instanceof ApiError ? err.message : 'Erro ao guardar regras.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Regras de qualificação</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Critérios processados pelo servidor com validação de consistência para evitar conflitos entre categorias.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => runValidation(rules)}
            disabled={validating}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>{validating ? 'A validar...' : 'Validar consistência'}</span>
          </button>
          <button
            type="button"
            onClick={addCategoryRule}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Nova categoria</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            <span>Guardar regras</span>
          </button>
        </div>
      </div>

      {/* Scope selector */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-center gap-3">
        <label className="text-xs font-semibold text-slate-700 whitespace-nowrap">Âmbito das regras:</label>
        <select
          value={scope}
          onChange={(e) => setScope(e.target.value)}
          className="h-9 px-3 text-xs rounded-lg border border-slate-300 bg-white text-slate-900"
        >
          <option value="GLOBAL">Regras globais (padrão)</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              Produto: {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* Consistency report banner */}
      {consistency && (
        <div
          className={`rounded-xl border p-4 space-y-2 ${
            consistency.isValid
              ? 'border-slate-200 bg-white'
              : 'border-red-300 bg-red-50'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {consistency.isValid ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-red-700 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1 text-xs">
              <p className={`font-semibold ${consistency.isValid ? 'text-slate-900' : 'text-red-900'}`}>
                {consistency.isValid
                  ? `Sem conflitos detectados (${consistency.coveredCount} de ${consistency.totalCombinations} combinações cobertas).`
                  : `Detectados ${consistency.conflicts.length} conflitos de sobreposição entre categorias.`}
              </p>
              {consistency.isValid && consistency.uncoveredCount > 0 && (
                <p className="text-slate-600">
                  As <strong>{consistency.uncoveredCount}</strong> combinações não abrangidas serão atribuídas automaticamente a{' '}
                  <strong>POR CLASSIFICAR</strong> para revisão administrativa.
                </p>
              )}
              {!consistency.isValid && (
                <div className="text-red-800 space-y-1 pt-1">
                  {consistency.conflicts.slice(0, 6).map((c, i) => (
                    <p key={i} className="font-mono text-[11px]">
                      P1={c.combination.q1}, P2={c.combination.q2}, Nota={c.combination.score} →{' '}
                      {c.matchedCategories.join(' / ')}
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">{error}</div>
      )}

      {message && (
        <div className="p-3.5 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800">
          {message}
        </div>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-14 flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
        </div>
      ) : (
        <div className="space-y-4">
          {rules.map((rule, idx) => (
            <div key={rule.id || `rule-${idx}`} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <input
                    type="text"
                    value={rule.categoryName}
                    onChange={(e) => updateRule(idx, { categoryName: e.target.value.toUpperCase() })}
                    className="h-9 px-3 text-sm font-semibold rounded-lg border border-slate-300 text-slate-900 uppercase"
                  />
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.isActive}
                      onChange={(e) => updateRule(idx, { isActive: e.target.checked })}
                      className="rounded border-slate-300"
                    />
                    <span>Regra activa</span>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => setRules((prev) => prev.filter((_, i) => i !== idx))}
                  className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remover</span>
                </button>
              </div>

              <input
                type="text"
                value={rule.description}
                onChange={(e) => updateRule(idx, { description: e.target.value })}
                placeholder="Descrição da regra..."
                className="w-full h-9 px-3 text-xs rounded-lg border border-slate-300 text-slate-700"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="space-y-1">
                  <label className="block text-slate-600 font-medium">Condição P1 e P2</label>
                  <select
                    value={rule.comboMode}
                    onChange={(e) =>
                      updateRule(idx, { comboMode: e.target.value as QualificationRule['comboMode'] })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-900"
                  >
                    <option value="both_yes">Ambas SIM</option>
                    <option value="one_yes">Uma SIM e outra NÃO</option>
                    <option value="both_no">Ambas NÃO</option>
                    <option value="exact">Combinação exacta</option>
                    <option value="any">Qualquer resposta</option>
                  </select>
                </div>

                {rule.comboMode === 'exact' && (
                  <>
                    <div className="space-y-1">
                      <label className="block text-slate-600 font-medium">Pergunta 1</label>
                      <select
                        value={rule.q1Mode}
                        onChange={(e) =>
                          updateRule(idx, { q1Mode: e.target.value as QualificationRule['q1Mode'] })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                      >
                        <option value="ANY">Qualquer</option>
                        <option value="SIM">SIM</option>
                        <option value="NAO">NÃO</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="block text-slate-600 font-medium">Pergunta 2</label>
                      <select
                        value={rule.q2Mode}
                        onChange={(e) =>
                          updateRule(idx, { q2Mode: e.target.value as QualificationRule['q2Mode'] })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white"
                      >
                        <option value="ANY">Qualquer</option>
                        <option value="SIM">SIM</option>
                        <option value="NAO">NÃO</option>
                      </select>
                    </div>
                  </>
                )}

                <div className="space-y-1">
                  <label className="block text-slate-600 font-medium">Nota mínima (0–10)</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={rule.scoreMin}
                    onChange={(e) => updateRule(idx, { scoreMin: Number(e.target.value) })}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono tabular-nums"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-slate-600 font-medium">Nota máxima (0–10)</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={rule.scoreMax}
                    onChange={(e) => updateRule(idx, { scoreMax: Number(e.target.value) })}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
