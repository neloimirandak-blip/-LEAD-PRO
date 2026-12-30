import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Loader2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  COMMERCIAL_STATUSES,
  DEFAULT_CLASSIFICATIONS,
  type CommercialStatus,
  type Lead,
  type LeadDetailDTO,
  type ProductWithStats,
} from '../../../shared/types.ts';
import { ApiError, apiFetch, downloadExportFile } from '../../lib/api.ts';
import { ClassificationTag } from '../ClassificationTag.tsx';

interface LeadsViewProps {
  products: ProductWithStats[];
  initialFilters?: { productId?: string; classification?: string; commercialStatus?: string };
}

function formatDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function LeadsView({ products, initialFilters }: LeadsViewProps) {
  const [search, setSearch] = useState('');
  const [productId, setProductId] = useState(initialFilters?.productId || 'ALL');
  const [classification, setClassification] = useState(initialFilters?.classification || 'ALL');
  const [commercialStatus, setCommercialStatus] = useState(initialFilters?.commercialStatus || 'ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Selected lead detail drawer
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [detail, setDetail] = useState<LeadDetailDTO | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailSaving, setDetailSaving] = useState(false);
  const [detailMessage, setDetailMessage] = useState<string | null>(null);

  const [editClassification, setEditClassification] = useState('');
  const [editStatus, setEditStatus] = useState<CommercialStatus>('Novo lead');
  const [editNextAction, setEditNextAction] = useState('');
  const [editNextActionDate, setEditNextActionDate] = useState('');
  const [editReasonNote, setEditReasonNote] = useState('');
  const [newNote, setNewNote] = useState('');
  const [addingNote, setAddingNote] = useState(false);

  // Sync external initial filters when clicking from dashboard/products
  useEffect(() => {
    if (initialFilters?.productId !== undefined) setProductId(initialFilters.productId || 'ALL');
    if (initialFilters?.classification !== undefined) setClassification(initialFilters.classification || 'ALL');
    if (initialFilters?.commercialStatus !== undefined) setCommercialStatus(initialFilters.commercialStatus || 'ALL');
    setPage(1);
  }, [initialFilters]);

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (search.trim()) params.set('search', search.trim());
      if (productId !== 'ALL') params.set('productId', productId);
      if (classification !== 'ALL') params.set('classification', classification);
      if (commercialStatus !== 'ALL') params.set('commercialStatus', commercialStatus);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);

      const res = await apiFetch<{ items: Lead[]; total: number; page: number; pageSize: number }>(
        `/api/admin/leads?${params.toString()}`,
      );
      setLeads(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar lista de leads.');
    } finally {
      setLoading(false);
    }
  }, [search, productId, classification, commercialStatus, dateFrom, dateTo, page]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      fetchLeads();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [fetchLeads]);

  const openLeadDetail = async (id: string) => {
    setSelectedLeadId(id);
    setDetail(null);
    setDetailLoading(true);
    setDetailMessage(null);
    setEditReasonNote('');
    setNewNote('');
    try {
      const data = await apiFetch<LeadDetailDTO>(`/api/admin/leads/${encodeURIComponent(id)}`);
      setDetail(data);
      setEditClassification(data.currentClassification);
      setEditStatus(data.commercialStatus);
      setEditNextAction(data.nextAction || '');
      setEditNextActionDate(data.nextActionDate || '');
    } catch (err) {
      setDetailMessage(err instanceof ApiError ? err.message : 'Falha ao abrir ficha do lead.');
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSaveLeadUpdate = async () => {
    if (!detail) return;
    setDetailSaving(true);
    setDetailMessage(null);
    try {
      const updated = await apiFetch<LeadDetailDTO>(`/api/admin/leads/${encodeURIComponent(detail.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          currentClassification: editClassification.trim(),
          commercialStatus: editStatus,
          nextAction: editNextAction.trim() || null,
          nextActionDate: editNextActionDate || null,
          reasonNote: editReasonNote.trim() || null,
        }),
      });
      setDetail(updated);
      setEditReasonNote('');
      setDetailMessage('Alterações guardadas com sucesso no histórico.');
      fetchLeads();
    } catch (err) {
      setDetailMessage(err instanceof ApiError ? err.message : 'Erro ao guardar alterações.');
    } finally {
      setDetailSaving(false);
    }
  };

  const handleAddNote = async () => {
    if (!detail || !newNote.trim()) return;
    setAddingNote(true);
    setDetailMessage(null);
    try {
      await apiFetch(`/api/admin/leads/${encodeURIComponent(detail.id)}/notes`, {
        method: 'POST',
        body: JSON.stringify({ content: newNote.trim() }),
      });
      setNewNote('');
      const refreshed = await apiFetch<LeadDetailDTO>(`/api/admin/leads/${encodeURIComponent(detail.id)}`);
      setDetail(refreshed);
      fetchLeads();
    } catch (err) {
      setDetailMessage(err instanceof ApiError ? err.message : 'Erro ao adicionar observação.');
    } finally {
      setAddingNote(false);
    }
  };

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExporting(format);
    setExportError(null);
    try {
      await downloadExportFile(format, {
        search: search.trim() || undefined,
        productId,
        classification,
        commercialStatus,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
      });
    } catch (err) {
      setExportError(err instanceof ApiError ? err.message : 'Falha ao exportar.');
    } finally {
      setExporting(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-5">
      {/* Header + Export buttons */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Todos os leads</h1>
          <p className="text-sm text-slate-500 mt-0.5 tabular-nums">
            {total} {total === 1 ? 'registo encontrado' : 'registos encontrados'} com os filtros activos.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-blue-600 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {exporting === 'xlsx' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />}
            <span>Exportar Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            disabled={exporting !== null}
            onClick={() => handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {exporting === 'csv' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            <span>CSV (.csv)</span>
          </button>
        </div>
      </div>

      {exportError && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">{exportError}</div>
      )}

      {/* Search & Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="relative">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Pesquisar por ID, nome, e-mail, telefone ou produto..."
            className="w-full h-10 pl-9 pr-4 text-sm rounded-lg border border-slate-300 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <select
            value={productId}
            onChange={(e) => {
              setProductId(e.target.value);
              setPage(1);
            }}
            className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">Todos os produtos</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={classification}
            onChange={(e) => {
              setClassification(e.target.value);
              setPage(1);
            }}
            className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">Todas as classificações</option>
            {DEFAULT_CLASSIFICATIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={commercialStatus}
            onChange={(e) => {
              setCommercialStatus(e.target.value);
              setPage(1);
            }}
            className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">Todos os estados</option>
            {COMMERCIAL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            aria-label="Data inicial"
            className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-blue-600"
          />

          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            aria-label="Data final"
            className="h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">{error}</div>
      )}

      {/* Leads Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[980px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Nome completo</th>
                <th className="py-3 px-4">E-mail</th>
                <th className="py-3 px-4">Telefone</th>
                <th className="py-3 px-4">Produto</th>
                <th className="py-3 px-4">Classificação</th>
                <th className="py-3 px-4">Estado comercial</th>
                <th className="py-3 px-4 text-right">Nota</th>
                <th className="py-3 px-4">Inscrição</th>
                <th className="py-3 px-4">Actualização</th>
                <th className="py-3 px-4 text-right">Acção</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {loading ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-slate-500">
                    <Loader2 className="h-5 w-5 animate-spin text-blue-600 mx-auto" />
                  </td>
                </tr>
              ) : leads.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-14 text-center text-slate-500">
                    Nenhum lead encontrado com os critérios seleccionados.
                  </td>
                </tr>
              ) : (
                leads.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                      {lead.shortCode}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 whitespace-nowrap">{lead.fullName}</td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{lead.email}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                      {lead.phone}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{lead.productNameSnapshot}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <ClassificationTag classification={lead.currentClassification} compact />
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">{lead.commercialStatus}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-medium text-slate-800 tabular-nums whitespace-nowrap">
                      {lead.score !== null ? `${lead.score}/10` : '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDateTime(lead.createdAt)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDateTime(lead.updatedAt)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openLeadDetail(lead.id)}
                        className="text-xs font-semibold text-blue-600 hover:text-blue-800 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        VER DETALHES
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <span className="tabular-nums">
            Página {page} de {totalPages}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="p-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              aria-label="Página anterior"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="p-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
              aria-label="Página seguinte"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Individual Lead Detail Slide-Over Drawer */}
      {selectedLeadId && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/40 backdrop-blur-[1px]">
          <div className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col overflow-hidden">
            {/* Drawer Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
              <div>
                <p className="text-xs font-mono text-slate-500 tabular-nums">
                  {detail ? `${detail.shortCode} · ${detail.productNameSnapshot}` : 'Ficha do lead'}
                </p>
                <h2 className="text-lg font-semibold text-slate-900">
                  {detail?.fullName || 'A carregar detalhes...'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLeadId(null)}
                className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                aria-label="Fechar ficha"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-7">
              {detailLoading || !detail ? (
                <div className="py-20 flex items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                </div>
              ) : (
                <>
                  {/* Contact & Meta Summary */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm pb-6 border-b border-slate-200">
                    <div>
                      <p className="text-xs text-slate-500">E-mail</p>
                      <p className="font-medium text-slate-900 mt-0.5 break-all">{detail.email}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Telefone</p>
                      <p className="font-mono font-medium text-slate-900 mt-0.5 tabular-nums">{detail.phone}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Classificação automática original</p>
                      <div className="mt-1">
                        <ClassificationTag classification={detail.originalClassification} compact />
                      </div>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Nota atribuída</p>
                      <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                        {detail.score !== null ? `${detail.score} / 10` : '—'}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Data de inscrição</p>
                      <p className="text-slate-800 mt-0.5 tabular-nums">{formatDateTime(detail.createdAt)}</p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500">Origem</p>
                      <p className="text-slate-800 mt-0.5">{detail.source}</p>
                    </div>
                  </div>

                  {/* Independent Qualification & Commercial Status Editor */}
                  <div className="space-y-4 pb-6 border-b border-slate-200">
                    <h3 className="text-sm font-semibold text-slate-900">Classificação e acompanhamento comercial</h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-600">
                          Classificação actual (manual)
                        </label>
                        <select
                          value={editClassification}
                          onChange={(e) => setEditClassification(e.target.value)}
                          className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-blue-600"
                        >
                          {Array.from(new Set([...DEFAULT_CLASSIFICATIONS, detail.currentClassification])).map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-600">
                          Estado comercial
                        </label>
                        <select
                          value={editStatus}
                          onChange={(e) => setEditStatus(e.target.value as CommercialStatus)}
                          className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-blue-600"
                        >
                          {COMMERCIAL_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-600">
                          Próxima acção comercial
                        </label>
                        <input
                          type="text"
                          value={editNextAction}
                          onChange={(e) => setEditNextAction(e.target.value)}
                          placeholder="Ex: Ligar para confirmar pagamento"
                          className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-600"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-slate-600">
                          Data da próxima acção
                        </label>
                        <input
                          type="date"
                          value={editNextActionDate}
                          onChange={(e) => setEditNextActionDate(e.target.value)}
                          className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-600"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-slate-600">
                        Motivo / nota da alteração (opcional)
                      </label>
                      <input
                        type="text"
                        value={editReasonNote}
                        onChange={(e) => setEditReasonNote(e.target.value)}
                        placeholder="Ex: Lead apresentou objeção relativamente ao preço."
                        className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                    </div>

                    {detailMessage && (
                      <p className="text-xs font-medium text-emerald-700">{detailMessage}</p>
                    )}

                    <button
                      type="button"
                      disabled={detailSaving}
                      onClick={handleSaveLeadUpdate}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {detailSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Guardar alterações</span>
                    </button>
                  </div>

                  {/* Questionnaire Answers Snapshot */}
                  <div className="space-y-3 pb-6 border-b border-slate-200">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900">Respostas ao questionário</h3>
                      {detail.questionnaireVersion && (
                        <span className="text-xs text-slate-500 font-mono">
                          Versão v{detail.questionnaireVersion.versionNumber}
                        </span>
                      )}
                    </div>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {detail.answers.map((ans) => (
                        <div key={ans.id} className="p-3.5 space-y-1">
                          <p className="text-xs text-slate-500">{ans.questionPromptSnapshot}</p>
                          <p className="text-sm font-semibold text-slate-900">{ans.answerLabel}</p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Administrative Notes */}
                  <div className="space-y-3 pb-6 border-b border-slate-200">
                    <h3 className="text-sm font-semibold text-slate-900">Observações administrativas</h3>
                    <div className="flex gap-2">
                      <textarea
                        rows={2}
                        value={newNote}
                        onChange={(e) => setNewNote(e.target.value)}
                        placeholder="Adicionar observação interna sobre este lead..."
                        className="flex-1 p-3 text-sm rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-600 resize-none"
                      />
                      <button
                        type="button"
                        disabled={addingNote || !newNote.trim()}
                        onClick={handleAddNote}
                        className="self-end inline-flex items-center gap-1 px-4 py-2.5 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-blue-600 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Adicionar</span>
                      </button>
                    </div>
                    {detail.notes.length === 0 ? (
                      <p className="text-xs text-slate-500">Ainda sem observações registadas.</p>
                    ) : (
                      <div className="space-y-2.5">
                        {detail.notes.map((n) => (
                          <div key={n.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                            <p className="text-sm text-slate-800 whitespace-pre-wrap">{n.content}</p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {n.createdBy} · {formatDateTime(n.createdAt)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Status & Classification History */}
                  <div className="space-y-3">
                    <h3 className="text-sm font-semibold text-slate-900">Histórico de alterações</h3>
                    <div className="space-y-2.5">
                      {detail.statusHistory.map((h) => (
                        <div key={h.id} className="text-xs border-b border-slate-100 pb-2.5 space-y-0.5">
                          <p className="text-slate-800">
                            <span className="font-semibold">
                              {h.field === 'classification'
                                ? 'Classificação'
                                : h.field === 'commercial_status'
                                ? 'Estado comercial'
                                : 'Próxima acção'}
                            </span>
                            {': '}
                            <span className="text-slate-500">{h.previousValue}</span>
                            {' → '}
                            <span className="font-semibold text-slate-900">{h.newValue}</span>
                          </p>
                          {h.note && <p className="text-slate-600">{h.note}</p>}
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            {h.changedBy} · {formatDateTime(h.createdAt)}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
