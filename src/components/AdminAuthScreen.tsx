import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2 } from 'lucide-react';
import { ApiError, apiFetch, setAuthToken } from '../lib/api.ts';

interface AdminAuthScreenProps {
  needsSetup: boolean;
  envManaged: boolean;
  onAuthenticated: (admin: { id: string; name: string; email: string }) => void;
  onBackToPublic: () => void;
}

type Mode = 'login' | 'setup' | 'recover' | 'reset';

export function AdminAuthScreen({
  needsSetup,
  envManaged,
  onAuthenticated,
  onBackToPublic,
}: AdminAuthScreenProps) {
  const [mode, setMode] = useState<Mode>(needsSetup ? 'setup' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetToken, setResetToken] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);

    if (mode === 'setup') {
      if (password.length < 8) {
        setError('A palavra-passe deve ter pelo menos 8 caracteres.');
        return;
      }
      if (password !== confirmPassword) {
        setError('As palavras-passe não coincidem.');
        return;
      }
      setLoading(true);
      try {
        const res = await apiFetch<{ token: string; admin: { id: string; name: string; email: string } }>(
          '/api/auth/setup',
          {
            method: 'POST',
            body: JSON.stringify({ name: name.trim(), email: email.trim(), password }),
          },
        );
        setAuthToken(res.token);
        onAuthenticated(res.admin);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Erro ao criar conta de administrador.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'login') {
      setLoading(true);
      try {
        const res = await apiFetch<{ token: string; admin: { id: string; name: string; email: string } }>(
          '/api/auth/login',
          {
            method: 'POST',
            body: JSON.stringify({ email: email.trim(), password }),
          },
        );
        setAuthToken(res.token);
        onAuthenticated(res.admin);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'E-mail ou palavra-passe incorrectos.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'recover') {
      setLoading(true);
      try {
        const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/request-reset', {
          method: 'POST',
          body: JSON.stringify({ email: email.trim() }),
        });
        setInfoMessage(res.message);
        setMode('reset');
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Não foi possível processar o pedido.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'reset') {
      if (password.length < 8) {
        setError('A nova palavra-passe deve ter pelo menos 8 caracteres.');
        return;
      }
      setLoading(true);
      try {
        const res = await apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken.trim(), newPassword: password }),
        });
        setInfoMessage(res.message);
        setPassword('');
        setResetToken('');
        setMode('login');
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Código inválido ou expirado.');
      } finally {
        setLoading(false);
      }
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-white">
      {/* Left Architectural Visual Panel */}
      <div className="hidden lg:flex lg:col-span-5 relative bg-[#0B1120] overflow-hidden flex-col justify-between p-12 text-white">
        <img
          src="/src/assets/images/leadpro_admin_auth_1798637992133.jpg"
          alt="Arquitectura empresarial Lead Pro"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-65"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B1120] via-[#0B1120]/55 to-[#0B1120]/40" />

        <div className="relative z-10">
          <span className="font-display text-xl font-bold tracking-tight text-white">Lead Pro</span>
        </div>

        <div className="relative z-10 space-y-4 max-w-md">
          <h2 className="text-3xl font-semibold tracking-tight leading-tight text-white">
            Capte melhor. Qualifique automaticamente. Venda com inteligência.
          </h2>
          <p className="text-sm text-slate-300 leading-relaxed">
            Centralize os seus potenciais clientes, acompanhe a evolução comercial por produto e tome decisões baseadas em dados reais.
          </p>
        </div>
      </div>

      {/* Right Form Panel */}
      <div className="lg:col-span-7 flex flex-col justify-between px-6 py-8 sm:px-12 lg:px-20">
        <div className="flex items-center justify-between">
          <span className="lg:hidden font-display text-lg font-bold tracking-tight text-slate-900">
            Lead Pro
          </span>
          <button
            type="button"
            onClick={onBackToPublic}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer ml-auto lg:ml-0"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Voltar à captação pública</span>
          </button>
        </div>

        <div className="w-full max-w-md mx-auto my-12 space-y-7">
          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">
              {mode === 'setup' && 'Configurar administrador principal'}
              {mode === 'login' && 'Acesso administrativo'}
              {mode === 'recover' && 'Recuperar palavra-passe'}
              {mode === 'reset' && 'Definir nova palavra-passe'}
            </h1>
            <p className="text-sm text-slate-500">
              {mode === 'setup' &&
                'Crie a conta exclusiva do administrador principal para proteger os seus leads e campanhas.'}
              {mode === 'login' &&
                'Inicie sessão para gerir produtos, perguntas, regras e acompanhar os seus leads.'}
              {mode === 'recover' &&
                'Introduza o e-mail da conta de administrador para gerar um código de recuperação.'}
              {mode === 'reset' &&
                'Introduza o código de recuperação e escolha uma nova palavra-passe segura.'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'setup' && (
              <div className="space-y-1.5">
                <label htmlFor="admin-name" className="block text-sm font-medium text-slate-700">
                  Nome do administrador
                </label>
                <input
                  id="admin-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Maria Fernandes"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            )}

            {(mode === 'login' || mode === 'setup' || mode === 'recover') && (
              <div className="space-y-1.5">
                <label htmlFor="admin-email" className="block text-sm font-medium text-slate-700">
                  Endereço de e-mail
                </label>
                <input
                  id="admin-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@suaempresa.com"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            )}

            {mode === 'reset' && (
              <div className="space-y-1.5">
                <label htmlFor="reset-token" className="block text-sm font-medium text-slate-700">
                  Código de recuperação
                </label>
                <input
                  id="reset-token"
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Cole o código de recuperação"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 font-mono text-sm text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            )}

            {(mode === 'login' || mode === 'setup' || mode === 'reset') && (
              <div className="space-y-1.5">
                <label htmlFor="admin-password" className="block text-sm font-medium text-slate-700">
                  {mode === 'reset' ? 'Nova palavra-passe' : 'Palavra-passe'}
                </label>
                <input
                  id="admin-password"
                  type="password"
                  required
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            )}

            {mode === 'setup' && (
              <div className="space-y-1.5">
                <label htmlFor="admin-password-confirm" className="block text-sm font-medium text-slate-700">
                  Confirmar palavra-passe
                </label>
                <input
                  id="admin-password-confirm"
                  type="password"
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repita a palavra-passe"
                  className="w-full h-11 px-3.5 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                />
              </div>
            )}

            {error && (
              <div role="alert" className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {infoMessage && (
              <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 text-xs text-emerald-800 flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{infoMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 text-white text-sm font-semibold hover:bg-blue-600 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {mode === 'setup' && 'Criar conta e entrar'}
                {mode === 'login' && 'Iniciar sessão'}
                {mode === 'recover' && 'Gerar código de recuperação'}
                {mode === 'reset' && 'Redefinir palavra-passe'}
              </span>
            </button>
          </form>

          {mode === 'login' && !envManaged && (
            <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfoMessage(null);
                  setMode('recover');
                }}
                className="hover:text-blue-600 transition-colors cursor-pointer"
              >
                Esqueceu-se da palavra-passe?
              </button>
            </div>
          )}

          {(mode === 'recover' || mode === 'reset') && (
            <div className="flex items-center gap-4 text-xs text-slate-500 pt-1">
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setInfoMessage(null);
                  setMode('login');
                }}
                className="hover:text-slate-900 transition-colors cursor-pointer"
              >
                Voltar ao login
              </button>
              {mode === 'recover' && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('reset');
                  }}
                  className="hover:text-blue-600 transition-colors cursor-pointer"
                >
                  Já tenho um código
                </button>
              )}
            </div>
          )}
        </div>

        <p className="text-xs text-slate-400">
          Lead Pro · Painel administrativo exclusivo
        </p>
      </div>
    </div>
  );
}
