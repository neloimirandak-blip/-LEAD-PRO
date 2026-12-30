import React, { useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  ExternalLink,
  Layers,
  Loader2,
  Plus,
  Power,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { ProductWithStats } from '../../../shared/types.ts';
import { ApiError, apiFetch } from '../../lib/api.ts';

interface ProductsViewProps {
  products: ProductWithStats[];
  onRefresh: () => Promise<void>;
  onViewLeads: (productId: string) => void;
  onConfigureQuestions: (productId: string) => void;
  onConfigureRules: (productId: string) => void;
}

interface ProductFormState {
  name: string;
  slug: string;
  description: string;
  imageUrl: string;
  category: string;
  salesUrl: string;
  isActive: boolean;
  useGlobalQuestions: boolean;
}

const emptyForm: ProductFormState = {
  name: '',
  slug: '',
  description: '',
  imageUrl: '/src/assets/images/leadpro_default_cover_1798637992868.jpg',
  category: 'Curso',
  salesUrl: '',
  isActive: true,
  useGlobalQuestions: true,
};

export function ProductsView({
  products,
  onRefresh,
  onViewLeads,
  onConfigureQuestions,
  onConfigureRules,
}: ProductsViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductWithStats | null>(null);
  const [form, setForm] = useState<ProductFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProductWithStats | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const openCreateModal = () => {
    setEditingProduct(null);
    setForm(emptyForm);
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (product: ProductWithStats) => {
    setEditingProduct(product);
    setForm({
      name: product.name,
      slug: product.slug,
      description: product.description,
      imageUrl: product.imageUrl || '',
      category: product.category,
      salesUrl: product.salesUrl,
      isActive: product.isActive,
      useGlobalQuestions: product.useGlobalQuestions,
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        name: form.name.trim(),
        slug: form.slug.trim() || undefined,
        description: form.description.trim(),
        imageUrl: form.imageUrl.trim() || null,
        category: form.category.trim() || 'Geral',
        salesUrl: form.salesUrl.trim(),
        isActive: form.isActive,
        useGlobalQuestions: form.useGlobalQuestions,
      };
      if (editingProduct) {
        await apiFetch(`/api/admin/products/${encodeURIComponent(editingProduct.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch('/api/admin/products', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Erro ao guardar produto.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (product: ProductWithStats) => {
    setBusyId(product.id);
    setActionError(null);
    try {
      await apiFetch(`/api/admin/products/${encodeURIComponent(product.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !product.isActive }),
      });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Erro ao actualizar estado do produto.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSetDefault = async (product: ProductWithStats) => {
    setBusyId(product.id);
    setActionError(null);
    try {
      await apiFetch(`/api/admin/products/${encodeURIComponent(product.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ isDefault: true, isActive: true }),
      });
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Erro ao definir campanha principal.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await apiFetch(`/api/admin/products/${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
      });
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Erro ao eliminar produto.');
    } finally {
      setDeleting(false);
    }
  };

  const copyCampaignLink = async (product: ProductWithStats) => {
    const url = `${window.location.origin}/p/${product.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(product.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore clipboard error
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Gestão de produtos</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Cada produto possui o seu próprio endereço de captação, histórico lógico de leads e versão de questionário.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>CRIAR PRODUTO</span>
        </button>
      </div>

      {actionError && (
        <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">{actionError}</div>
      )}

      {products.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <Layers className="h-8 w-8 text-slate-400 mx-auto" />
          <p className="text-sm text-slate-600">Ainda não existem produtos ou campanhas criados.</p>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-blue-600 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Criar primeiro produto</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {products.map((product) => {
            const publicPath = `/p/${product.slug}`;
            const isBusy = busyId === product.id;

            return (
              <div
                key={product.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
              >
                {/* Media header */}
                <div className="h-36 w-full bg-[#0B1120] relative overflow-hidden">
                  {product.imageUrl ? (
                    <img
                      src={product.imageUrl}
                      alt={product.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover opacity-80"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-800 to-blue-950" />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0B1120]/90 via-[#0B1120]/30 to-transparent" />
                  <div className="absolute bottom-3 left-5 right-5 flex items-end justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium text-slate-300">
                        {product.category}
                        {product.isDefault ? ' · Principal (/)' : ''}
                        {' · '}
                        {product.isActive ? 'Activo' : 'Inactivo'}
                      </p>
                      <h2 className="text-lg font-semibold text-white truncate">{product.name}</h2>
                    </div>
                    <span className="text-[11px] font-mono text-slate-300 whitespace-nowrap shrink-0">
                      v{product.versionNumber}
                    </span>
                  </div>
                </div>

                {/* Body */}
                <div className="p-5 flex-1 flex flex-col justify-between gap-5">
                  <div className="space-y-4">
                    {product.description && (
                      <p className="text-sm text-slate-600 line-clamp-2">{product.description}</p>
                    )}

                    {/* Numeric lead stats */}
                    <div className="grid grid-cols-4 gap-2 border-y border-slate-100 py-3">
                      <div>
                        <p className="text-[11px] text-slate-500">Total</p>
                        <p className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                          {product.totalLeads}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-red-700 font-medium">Quentes</p>
                        <p className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                          {product.hotLeads}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-amber-700 font-medium">Mornos</p>
                        <p className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                          {product.warmLeads}
                        </p>
                      </div>
                      <div>
                        <p className="text-[11px] text-sky-700 font-medium">Frios</p>
                        <p className="text-lg font-semibold font-mono tabular-nums text-slate-900">
                          {product.coldLeads}
                        </p>
                      </div>
                    </div>

                    {/* Public link copy row */}
                    <div className="flex items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                      <span className="font-mono text-slate-700 truncate">{publicPath}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => copyCampaignLink(product)}
                          className="inline-flex items-center gap-1 font-medium text-blue-600 hover:text-blue-800 cursor-pointer whitespace-nowrap"
                        >
                          {copiedId === product.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedId === product.id ? 'Copiado' : 'Copiar'}</span>
                        </button>
                        <a
                          href={publicPath}
                          target="_blank"
                          rel="noreferrer"
                          className="text-slate-500 hover:text-slate-900"
                          title="Abrir página pública"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  </div>

                  {/* Quick links + CRUD actions */}
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium">
                      <button
                        type="button"
                        onClick={() => onViewLeads(product.id)}
                        className="inline-flex items-center gap-1 text-slate-800 hover:text-blue-600 cursor-pointer whitespace-nowrap"
                      >
                        <Users className="h-3.5 w-3.5" />
                        <span>Ver leads ({product.totalLeads})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onConfigureQuestions(product.id)}
                        className="text-slate-600 hover:text-blue-600 cursor-pointer whitespace-nowrap"
                      >
                        Perguntas ({product.questionsCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => onConfigureRules(product.id)}
                        className="text-slate-600 hover:text-blue-600 cursor-pointer whitespace-nowrap"
                      >
                        Regras de qualificação
                      </button>
                      {!product.isDefault && product.isActive && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSetDefault(product)}
                          className="text-slate-500 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                        >
                          Definir como principal
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => openEditModal(product)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>EDITAR</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleActive(product)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                      >
                        <Power className="h-3.5 w-3.5" />
                        <span>{product.isActive ? 'DESACTIVAR' : 'ACTIVAR'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(product)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-red-200 bg-white text-red-700 hover:bg-red-50 cursor-pointer ml-auto"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>ELIMINAR</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]">
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg bg-white rounded-xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {editingProduct ? 'Editar produto' : 'Criar novo produto'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">Nome do produto *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Ex: Curso de Marketing Digital"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">Endereço personalizado (slug)</label>
                  <input
                    type="text"
                    value={form.slug}
                    onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
                    placeholder="marketing-digital"
                    className="w-full h-10 px-3 text-sm font-mono rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-700">Categoria</label>
                  <input
                    type="text"
                    value={form.category}
                    onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                    placeholder="Ex: Educação, Consultoria"
                    className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">Descrição</label>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  placeholder="Breve descrição da campanha..."
                  className="w-full p-3 text-sm rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-600 resize-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">Link da página de vendas (redireccionamento)</label>
                <input
                  type="url"
                  value={form.salesUrl}
                  onChange={(e) => setForm((f) => ({ ...f, salesUrl: e.target.value }))}
                  placeholder="https://seusite.com/pagina-de-vendas"
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-600"
                />
                <p className="text-[11px] text-slate-500">
                  Alterar este link nunca apaga leads anteriores. Se ficar vazio, será exibido o ecrã de confirmação.
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">URL da imagem ou logótipo</label>
                <input
                  type="text"
                  value={form.imageUrl}
                  onChange={(e) => setForm((f) => ({ ...f, imageUrl: e.target.value }))}
                  placeholder="https://... ou /src/assets/..."
                  className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-blue-600"
                />
              </div>

              <div className="flex items-center gap-6 pt-1 text-xs text-slate-700">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Campanha activa</span>
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.useGlobalQuestions}
                    onChange={(e) => setForm((f) => ({ ...f, useGlobalQuestions: e.target.checked }))}
                    className="rounded border-slate-300 text-blue-600"
                  />
                  <span>Usar perguntas globais</span>
                </label>
              </div>

              {formError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">{formError}</p>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-2 bg-slate-50">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Guardar produto</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Soft Delete Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50">
          <div className="w-full max-w-md bg-white rounded-xl border border-slate-200 shadow-2xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-900">Confirmar eliminação</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Tem a certeza de que pretende eliminar o produto <strong>{deleteTarget.name}</strong>?
              O endereço público deixará de aceitar novas inscrições, mas todos os{' '}
              <strong>{deleteTarget.totalLeads}</strong> leads históricos permanecerão guardados na base de dados central.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer"
              >
                {deleting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Sim, eliminar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
