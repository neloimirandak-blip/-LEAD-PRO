import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Area,
  AreaChart,
} from 'recharts';
import { ArrowUpRight, Copy, Check, Loader2, RefreshCw } from 'lucide-react';
import { COMMERCIAL_STATUSES, type DashboardMetrics, type ProductWithStats } from '../../../shared/types.ts';
import { ApiError, apiFetch } from '../../lib/api.ts';

interface DashboardViewProps {
  products: ProductWithStats[];
  onGoToLeads: (filters?: { productId?: string; classification?: string; commercialStatus?: string }) => void;
}

export function DashboardView({ products, onGoToLeads }: DashboardViewProps) {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [productId, setProductId] = useState('ALL');
  const [classification, setClassification] = useState('ALL');
  const [commercialStatus, setCommercialStatus] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const loadMetrics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (productId !== 'ALL') params.set('productId', productId);
      if (classification !== 'ALL') params.set('classification', classification);
      if (commercialStatus !== 'ALL') params.set('commercialStatus', commercialStatus);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      const data = await apiFetch<DashboardMetrics>(`/api/admin/dashboard?${params.toString()}`);
      setMetrics(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar indicadores.');
    } finally {
      setLoading(false);
    }
  }, [productId, classification, commercialStatus, dateFrom, dateTo]);

  useEffect(() => {
    loadMetrics();
  }, [loadMetrics]);

  const defaultCampaignUrl = `${window.location.origin}/`;
  const copyMainLink = async () => {
    try {
      await navigator.clipboard.writeText(defaultCampaignUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const clearFilters = () => {
    setProductId('ALL');
    setClassification('ALL');
    setCommercialStatus('ALL');
    setDateFrom('');
    setDateTo('');
  };

  const hasFilters =
    productId !== 'ALL' || classification !== 'ALL' || commercialStatus !== 'ALL' || Boolean(dateFrom) || Boolean(dateTo);

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Painel geral</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Indicadores calculados em tempo real a partir dos leads registados na base de dados.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={copyMainLink}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {copiedLink ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copiedLink ? 'Link copiado' : 'Copiar link público'}</span>
          </button>
          <button
            type="button"
            onClick={loadMetrics}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {/* Filters strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-slate-500">Produto</label>
          <select
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">Todos os produtos</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-slate-500">Classificação</label>
          <select
            value={classification}
            onChange={(e) => setClassification(e.target.value)}
            className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">Todas as classificações</option>
            <option value="QUENTE">QUENTE</option>
            <option value="MORNO">MORNO</option>
            <option value="FRIO">FRIO</option>
            <option value="POR CLASSIFICAR">POR CLASSIFICAR</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-slate-500">Estado comercial</label>
          <select
            value={commercialStatus}
            onChange={(e) => setCommercialStatus(e.target.value)}
            className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-blue-600"
          >
            <option value="ALL">Todos os estados</option>
            {COMMERCIAL_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-slate-500">Data inicial</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-blue-600"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <label className="block text-[11px] font-medium text-slate-500">Data final</label>
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-[11px] text-blue-600 hover:underline cursor-pointer"
              >
                Limpar
              </button>
            )}
          </div>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full h-9 px-2.5 text-xs rounded-lg border border-slate-300 bg-white text-slate-800 focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 bg-red-50 text-sm text-red-800">{error}</div>
      )}

      {loading && !metrics ? (
        <div className="bg-white border border-slate-200 rounded-xl p-16 flex items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
        </div>
      ) : metrics ? (
        <>
          {/* Primary KPI Strip */}
          <div className="bg-white border border-slate-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => onGoToLeads({ productId, classification: 'ALL', commercialStatus })}
              className="p-5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-slate-500">Total de leads captados</p>
              <p className="text-3xl font-semibold font-mono tabular-nums text-slate-900 mt-1.5">
                {metrics.totalLeads}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.todayLeads} hoje · {metrics.last7DaysLeads} nos últimos 7 dias
              </p>
            </button>

            <button
              type="button"
              onClick={() => onGoToLeads({ productId, classification: 'QUENTE' })}
              className="p-5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-red-700">Leads quentes</p>
              <p className="text-3xl font-semibold font-mono tabular-nums text-slate-900 mt-1.5">
                {metrics.hotLeads}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.totalLeads > 0 ? `${Math.round((metrics.hotLeads / metrics.totalLeads) * 100)}% do total` : 'Alta prioridade comercial'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onGoToLeads({ productId, classification: 'MORNO' })}
              className="p-5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-amber-700">Leads mornos</p>
              <p className="text-3xl font-semibold font-mono tabular-nums text-slate-900 mt-1.5">
                {metrics.warmLeads}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.totalLeads > 0 ? `${Math.round((metrics.warmLeads / metrics.totalLeads) * 100)}% do total` : 'Potencial para nutrição'}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onGoToLeads({ productId, classification: 'FRIO' })}
              className="p-5 text-left hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-sky-700">Leads frios</p>
              <p className="text-3xl font-semibold font-mono tabular-nums text-slate-900 mt-1.5">
                {metrics.coldLeads}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.unclassifiedLeads > 0
                  ? `${metrics.unclassifiedLeads} por classificar`
                  : metrics.totalLeads > 0
                  ? `${Math.round((metrics.coldLeads / metrics.totalLeads) * 100)}% do total`
                  : 'Baixa urgência actual'}
              </p>
            </button>
          </div>

          {/* Secondary Commercial KPI Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Últimos 30 dias</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {metrics.last30DaysLeads}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onGoToLeads({ productId, commercialStatus: 'Já comprou' })}
              className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300 transition-colors cursor-pointer"
            >
              <p className="text-xs text-emerald-700 font-medium">Já comprou</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {metrics.purchasedLeads}
              </p>
            </button>
            <button
              type="button"
              onClick={() => onGoToLeads({ productId, commercialStatus: 'Em negociação' })}
              className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300 transition-colors cursor-pointer"
            >
              <p className="text-xs text-blue-700 font-medium">Em negociação</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {metrics.negotiationLeads}
              </p>
            </button>
            <button
              type="button"
              onClick={() => onGoToLeads({ productId, commercialStatus: 'Pendente' })}
              className="bg-white border border-slate-200 rounded-xl p-4 text-left hover:border-slate-300 transition-colors cursor-pointer"
            >
              <p className="text-xs text-slate-600 font-medium">Pendentes</p>
              <p className="text-2xl font-semibold font-mono tabular-nums text-slate-900 mt-1">
                {metrics.pendingLeads}
              </p>
            </button>
          </div>

          {metrics.totalLeads === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
              <div className="space-y-1.5">
                <h2 className="text-lg font-semibold text-slate-900">
                  Ainda não existem leads registados{hasFilters ? ' com estes filtros' : ''}
                </h2>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  Partilhe o endereço público da sua campanha. Assim que o primeiro visitante responder às perguntas e submeter os contactos, os gráficos e indicadores serão actualizados automaticamente.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <a
                  href="/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                >
                  <span>Abrir formulário público</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </a>
                {hasFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="inline-flex items-center px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Limpar filtros
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Timeline Chart */}
              <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">Evolução nos últimos 14 dias</h2>
                  <span className="text-xs text-slate-500 tabular-nums">{metrics.last30DaysLeads} em 30 dias</span>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={metrics.timeline} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                      <defs>
                        <linearGradient id="leadTotalGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#2563EB" stopOpacity={0.2} />
                          <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '8px',
                          border: '1px solid #E2E8F0',
                          fontSize: '12px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="total"
                        name="Leads"
                        stroke="#2563EB"
                        strokeWidth={2}
                        fillOpacity={1}
                        fill="url(#leadTotalGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Classification Donut */}
              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <h2 className="text-sm font-semibold text-slate-900">Distribuição por classificação</h2>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={metrics.byClassification}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={78}
                        paddingAngle={2}
                      >
                        {metrics.byClassification.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-1.5">
                  {metrics.byClassification.map((item) => (
                    <div key={item.name} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 text-slate-700">
                        <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: item.color }} />
                        <span>{item.name}</span>
                      </span>
                      <span className="font-mono tabular-nums font-medium text-slate-900">{item.value}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* By Product Bar Chart */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <h2 className="text-sm font-semibold text-slate-900">Leads por produto</h2>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={metrics.byProduct} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="productName" tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={{ borderRadius: '8px', border: '1px solid #E2E8F0', fontSize: '12px' }} />
                      <Bar dataKey="hot" name="Quentes" stackId="a" fill="#DC2626" />
                      <Bar dataKey="warm" name="Mornos" stackId="a" fill="#D97706" />
                      <Bar dataKey="cold" name="Frios" stackId="a" fill="#0284C7" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Commercial Status Breakdown */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <h2 className="text-sm font-semibold text-slate-900">Estados comerciais</h2>
                <div className="space-y-2.5">
                  {metrics.byStatus.map((row) => {
                    const pct = metrics.totalLeads > 0 ? Math.round((row.count / metrics.totalLeads) * 100) : 0;
                    return (
                      <div key={row.status} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-slate-700 font-medium">{row.status}</span>
                          <span className="font-mono tabular-nums text-slate-600">
                            {row.count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div className="h-full bg-slate-900 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
