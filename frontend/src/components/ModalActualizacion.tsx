'use client';

import React, { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';

interface ModalActualizacionProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
}

interface EstadoActualizacion {
  repo: string;
  rama: string;
  modo_ejecucion: string;
  hay_actualizacion: boolean;
  version_local: {
    sha: string | null;
    sha_corto: string;
    mensaje?: string | null;
    fecha?: string | null;
  };
  version_remota: {
    sha: string;
    sha_corto: string;
    mensaje: string;
    fecha?: string | null;
    autor?: string;
    url_commit?: string;
  };
  db_protegida: boolean;
}

interface ResultadoAplicar {
  status: string;
  modo_ejecucion: string;
  archivos_actualizados: number;
  respaldo_bd?: string | null;
  requiere_reinicio: boolean;
  detalles: string[];
  mensaje: string;
}

export const ModalActualizacion: React.FC<ModalActualizacionProps> = ({
  isOpen,
  onClose,
  apiBaseUrl = '/api-backend',
}) => {
  const [verificando, setVerificando] = useState<boolean>(false);
  const [aplicando, setAplicando] = useState<boolean>(false);
  const [estado, setEstado] = useState<EstadoActualizacion | null>(null);
  const [resultado, setResultado] = useState<ResultadoAplicar | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tokenGithub, setTokenGithub] = useState<string>('');
  const [mostrarToken, setMostrarToken] = useState<boolean>(false);

  const verificar = useCallback(async (tokenOpcional?: string) => {
    setVerificando(true);
    setErrorMsg(null);
    setResultado(null);
    try {
      const tk = (tokenOpcional ?? tokenGithub).trim();
      const qs = tk ? `?token=${encodeURIComponent(tk)}` : '';
      const res = await fetch(`${apiBaseUrl}/sistema/verificar-actualizacion${qs}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.detail || 'No se pudo consultar GitHub.');
      }
      setEstado(json);
    } catch (err: any) {
      const msg = err.message || 'Error al verificar actualizaciones.';
      setErrorMsg(msg);
      if (msg.includes('privado') || msg.includes('404') || msg.includes('403')) {
        setMostrarToken(true);
      }
    } finally {
      setVerificando(false);
    }
  }, [apiBaseUrl, tokenGithub]);

  useEffect(() => {
    if (isOpen) {
      verificar();
    }
  }, [isOpen, verificar]);

  const handleAplicar = async () => {
    const toastId = toast.loading('Descargando actualización y respaldando horarios.db...');
    setAplicando(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${apiBaseUrl}/sistema/aplicar-actualizacion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tokenGithub.trim() || null }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.detail || 'No se pudo aplicar la actualización.');
      }
      setResultado(json);
      toast.success('¡Actualización aplicada! Recarga la página para ver los cambios.', {
        id: toastId,
        duration: 5000,
      });
    } catch (err: any) {
      const msg = err.message || 'Error al aplicar la actualización.';
      setErrorMsg(msg);
      toast.error(msg, { id: toastId });
    } finally {
      setAplicando(false);
    }
  };

  if (!isOpen) return null;

  const formatearFecha = (iso?: string | null) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('es-CL', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden">
        {/* Cabecera */}
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center text-sm font-bold">
              🔄
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Actualizaciones del Sistema
              </h3>
              <p className="text-[11px] text-slate-500">
                Sincronización segura desde GitHub (leandruko/horarios)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 font-bold text-sm px-2 py-1 rounded-lg cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Contenido */}
        <div className="p-5 space-y-4 text-xs">
          {verificando && (
            <div className="p-6 text-center space-y-2">
              <div className="text-lg animate-spin inline-block">⏳</div>
              <p className="font-semibold text-slate-700">
                Consultando última versión en GitHub...
              </p>
            </div>
          )}

          {!verificando && errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-2">
              <div className="font-bold">⚠️ No se pudo verificar</div>
              <p className="text-[11px] leading-relaxed">{errorMsg}</p>
            </div>
          )}

          {!verificando && resultado && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 space-y-2.5">
              <div className="font-extrabold text-sm">✅ ¡Actualización aplicada correctamente!</div>
              <p className="text-xs leading-relaxed">{resultado.mensaje}</p>
              <ul className="space-y-1 text-[11px] text-emerald-900 list-disc pl-4">
                {resultado.detalles.map((d, idx) => (
                  <li key={idx}>{d}</li>
                ))}
                {resultado.respaldo_bd && (
                  <li>Respaldo automático creado: <strong>{resultado.respaldo_bd}</strong></li>
                )}
              </ul>
              <div className="pt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-xs cursor-pointer"
                >
                  🔄 Recargar Página Ahora
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-semibold rounded-xl cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          )}

          {!verificando && !resultado && estado && (
            <div className="space-y-3.5">
              {estado.hay_actualizacion ? (
                <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-indigo-950 text-sm">
                      ✨ ¡Nueva versión disponible!
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white font-bold text-[10px]">
                      {estado.version_remota.sha_corto}
                    </span>
                  </div>
                  <p className="text-indigo-900 font-semibold">
                    “{estado.version_remota.mensaje || 'Actualización de diseño y mejoras'}”
                  </p>
                  <div className="text-[11px] text-indigo-700 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>Fecha: {formatearFecha(estado.version_remota.fecha)}</span>
                    <span>•</span>
                    <span>Tu versión actual: {estado.version_local.sha_corto}</span>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-emerald-950 text-sm">
                      ✅ Tu sistema ya está al día
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[10px]">
                      {estado.version_remota.sha_corto}
                    </span>
                  </div>
                  <p className="text-emerald-900">
                    Último cambio: “{estado.version_remota.mensaje}” ({formatearFecha(estado.version_remota.fecha)})
                  </p>
                </div>
              )}

              {/* Garantía de protección de horarios.db */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2">
                <span className="text-sm shrink-0">🛡️</span>
                <div>
                  <strong className="text-slate-800">Base de datos protegida:</strong> al actualizar solo se renueva el diseño y la lógica del programa. Tu archivo <code className="bg-slate-200/70 px-1 rounded">horarios.db</code> jamás se borra y se respalda automáticamente en <code className="bg-slate-200/70 px-1 rounded">backups/</code>.
                </div>
              </div>
            </div>
          )}

          {/* Token opcional para repos privados */}
          <div className="pt-1">
            <button
              type="button"
              onClick={() => setMostrarToken((prev) => !prev)}
              className="text-[11px] font-semibold text-slate-500 hover:text-indigo-700 cursor-pointer"
            >
              {mostrarToken ? '▲ Ocultar opciones de repositorio privado' : '🔑 ¿Repositorio privado? Ingresar Token de lectura'}
            </button>
            {mostrarToken && (
              <div className="mt-2 flex gap-2">
                <input
                  type="password"
                  placeholder="ghp_... (Token lectura GitHub)"
                  value={tokenGithub}
                  onChange={(e) => setTokenGithub(e.target.value)}
                  className="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => verificar(tokenGithub)}
                  disabled={verificando}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl cursor-pointer"
                >
                  Probar
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Pie de acciones */}
        {!resultado && (
          <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => verificar()}
              disabled={verificando || aplicando}
              className="px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Volver a comprobar
            </button>

            <div className="flex items-center gap-2">
              {estado && (
                <button
                  type="button"
                  onClick={handleAplicar}
                  disabled={verificando || aplicando}
                  className={`px-4 py-2 rounded-xl text-xs font-extrabold shadow-xs transition-all cursor-pointer disabled:opacity-50 ${
                    estado.hay_actualizacion
                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                      : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                  }`}
                >
                  {aplicando
                    ? 'Actualizando...'
                    : estado.hay_actualizacion
                    ? '⬇️ Descargar y Aplicar Actualización'
                    : 'Reinstalar última versión'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ModalActualizacion;
