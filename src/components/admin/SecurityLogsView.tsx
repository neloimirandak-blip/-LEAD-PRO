import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Shield } from 'lucide-react';
import type { AdminActivityLog } from '../../../shared/types.ts';
import { ApiError, apiFetch } from '../../lib/api.ts';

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

export function SecurityLogsView() {
  const [logs, setLogs] = useState<AdminActivityLog[]>([]);
  const [loading, setLoading] = useState(true);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  useEffect(() => {
    const loadLogs = async () => {
      setLoading(true);
      try {
        const res = await apiFetch<{ logs: AdminActivityLog[] }>('/api/admin/activity-logs?limit=100');
        setLogs(res.logs);
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    };
    loadLogs();
  }, []);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);
    if (newPassword.length < 8) {
      setPwError('A nova palavra-passe deve ter pelo menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('As palavras-passe não coincidem.');
      return;
    }
    setPwSaving(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwSuccess('Palavra-passe actualizada com sucesso.');
    } catch (err) {
      setPwError(err instanceof ApiError ? err.message : 'Erro ao actualizar palavra-passe.');
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Segurança e registo de actividades</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Gira a palavra-passe do administrador principal e audite as operações realizadas no painel.
        </p>
      </div>

      {/* Password change form */}
      <form
        onSubmit={handleChangePassword}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4 max-w-xl"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Shield className="h-4 w-4 text-blue-600" />
          <span>Alterar palavra-passe do administrador</span>
        </div>

        <div className="space-y-3">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-slate-600">Palavra-passe actual</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-600">Nova palavra-passe</label>
              <input
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div className="space-y-1">
              <label className="block text-xs font-medium text-slate-600">Confirmar nova palavra-passe</label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300"
              />
            </div>
          </div>
        </div>

        {pwError && <p className="text-xs text-red-700">{pwError}</p>}
        {pwSuccess && (
          <p className="text-xs text-emerald-700 flex items-center gap-1.5">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{pwSuccess}</span>
          </p>
        )}

        <button
          type="submit"
          disabled={pwSaving}
          className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white hover:bg-blue-600 disabled:opacity-60 cursor-pointer"
        >
          {pwSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>Actualizar palavra-passe</span>
        </button>
      </form>

      {/* Activity Logs Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">Actividades administrativas recentes</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[700px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                <th className="py-2.5 px-4">Data / Hora</th>
                <th className="py-2.5 px-4">Administrador</th>
                <th className="py-2.5 px-4">Acção</th>
                <th className="py-2.5 px-4">Detalhes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center">
                    <Loader2 className="h-5 w-5 animate-spin text-blue-600 mx-auto" />
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-slate-500">
                    Ainda sem actividades registadas.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                      {formatDateTime(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">{log.adminEmail}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-800 whitespace-nowrap">{log.action}</td>
                    <td className="py-2.5 px-4 text-slate-600">{log.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
