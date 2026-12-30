import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  ExternalLink,
  HelpCircle,
  Layers,
  LogOut,
  Menu,
  Shield,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import type { ProductWithStats } from '../../shared/types.ts';
import { apiFetch, setAuthToken } from '../lib/api.ts';
import { DashboardView } from './admin/DashboardView.tsx';
import { LeadsView } from './admin/LeadsView.tsx';
import { ProductsView } from './admin/ProductsView.tsx';
import { QuestionsBuilderView } from './admin/QuestionsBuilderView.tsx';
import { RulesBuilderView } from './admin/RulesBuilderView.tsx';
import { SecurityLogsView } from './admin/SecurityLogsView.tsx';

type AdminTab = 'dashboard' | 'leads' | 'products' | 'questions' | 'rules' | 'security';

interface AdminLayoutProps {
  admin: { id: string; name: string; email: string };
  onLogout: () => void;
  onOpenPublic: () => void;
}

const NAV_ITEMS: Array<{ id: AdminTab; label: string; icon: typeof BarChart3 }> = [
  { id: 'dashboard', label: 'Painel geral', icon: BarChart3 },
  { id: 'leads', label: 'Todos os leads', icon: Users },
  { id: 'products', label: 'Gestão de produtos', icon: Layers },
  { id: 'questions', label: 'Construtor de perguntas', icon: HelpCircle },
  { id: 'rules', label: 'Regras de qualificação', icon: SlidersHorizontal },
  { id: 'security', label: 'Segurança e logs', icon: Shield },
];

export function AdminLayout({ admin, onLogout, onOpenPublic }: AdminLayoutProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [products, setProducts] = useState<ProductWithStats[]>([]);
  const [leadInitialFilters, setLeadInitialFilters] = useState<
    { productId?: string; classification?: string; commercialStatus?: string } | undefined
  >(undefined);
  const [questionsScope, setQuestionsScope] = useState<string>('GLOBAL');
  const [rulesScope, setRulesScope] = useState<string>('GLOBAL');

  const fetchProducts = useCallback(async () => {
    try {
      const res = await apiFetch<{ products: ProductWithStats[] }>('/api/admin/products');
      setProducts(res.products);
    } catch {
      // handled per view
    }
  }, []);

  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network errors on logout
    }
    setAuthToken(null);
    onLogout();
  };

  const navigateTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    if (tab === 'leads' && !leadInitialFilters) {
      setLeadInitialFilters(undefined);
    }
  };

  const handleGoToLeads = (filters?: { productId?: string; classification?: string; commercialStatus?: string }) => {
    setLeadInitialFilters(filters ? { ...filters } : undefined);
    setActiveTab('leads');
    setMobileMenuOpen(false);
  };

  const handleConfigureQuestions = (productId: string) => {
    setQuestionsScope(productId);
    setActiveTab('questions');
    setMobileMenuOpen(false);
  };

  const handleConfigureRules = (productId: string) => {
    setRulesScope(productId);
    setActiveTab('rules');
    setMobileMenuOpen(false);
  };

  const currentNavLabel = NAV_ITEMS.find((i) => i.id === activeTab)?.label || 'Painel geral';

  const sidebarContent = (
    <div className="h-full flex flex-col bg-[#0B1120] text-slate-300">
      {/* Brand Header */}
      <div className="px-6 py-5 border-b border-slate-800/80 flex items-center justify-between">
        <span className="font-display text-lg font-bold tracking-tight text-white">Lead Pro</span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-slate-400 hover:text-white cursor-pointer"
          aria-label="Fechar menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTab(item.id)}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer text-left ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Bottom Profile & Logout */}
      <div className="p-4 border-t border-slate-800/80 space-y-3">
        <div className="px-2">
          <p className="text-xs font-semibold text-white truncate">{admin.name}</p>
          <p className="text-[11px] text-slate-400 truncate">{admin.email}</p>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Terminar sessão</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC]">
      {/* Desktop Fixed Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full">{sidebarContent}</aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline">Administração</span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">{currentNavLabel}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenPublic}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Ver captação pública</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        </header>

        {/* Scrollable View Body */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1400px] w-full mx-auto">
          {activeTab === 'dashboard' && (
            <DashboardView products={products} onGoToLeads={handleGoToLeads} />
          )}
          {activeTab === 'leads' && (
            <LeadsView products={products} initialFilters={leadInitialFilters} />
          )}
          {activeTab === 'products' && (
            <ProductsView
              products={products}
              onRefresh={fetchProducts}
              onViewLeads={(productId) => handleGoToLeads({ productId })}
              onConfigureQuestions={handleConfigureQuestions}
              onConfigureRules={handleConfigureRules}
            />
          )}
          {activeTab === 'questions' && (
            <QuestionsBuilderView
              products={products}
              initialScope={questionsScope}
              onRefreshProducts={fetchProducts}
            />
          )}
          {activeTab === 'rules' && (
            <RulesBuilderView products={products} initialScope={rulesScope} />
          )}
          {activeTab === 'security' && <SecurityLogsView />}
        </main>
      </div>
    </div>
  );
}
