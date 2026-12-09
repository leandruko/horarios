'use client';

import React, { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  RefreshCw,
  X,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  ShieldCheck,
  Download,
  Loader2,
} from 'lucide-react';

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

  const verificar = useCallback(async () => {
    setVerificando(true);
    setErrorMsg(null);
    setResultado(null);
    try {
      const res = await fetch(`${apiBaseUrl}/sistema/verificar-actualizacion`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.detail || 'No se pudo consultar el canal de actualizaciones.');
      }
      setEstado(json);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al verificar actualizaciones.');
    } finally {
      setVerificando(false);
    }
  }, [apiBaseUrl]);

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
        body: JSON.stringify({}),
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
            <span className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <RefreshCw className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Actualizaciones del Sistema
              </h3>
              <p className="text-[11px] text-slate-500">
                Sincronización directa desde GitHub (sin cuenta ni contraseñas)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-200/60 cursor-pointer"
            aria-label="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Contenido */}
        <div className="p-5 space-y-4 text-xs">
          {verificando && (
            <div className="p-6 text-center space-y-2">
              <Loader2 className="w-6 h-6 text-indigo-600 animate-spin mx-auto" />
              <p className="font-semibold text-slate-700">
                Buscando actualizaciones disponibles...
              </p>
            </div>
          )}

          {!verificando && errorMsg && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 space-y-2">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>No se pudo verificar</span>
              </div>
              <p className="text-[11px] leading-relaxed">{errorMsg}</p>
            </div>
          )}

          {!verificando && resultado && (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-950 space-y-2.5">
              <div className="font-extrabold text-sm flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>¡Actualización aplicada correctamente!</span>
              </div>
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
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl shadow-xs cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Recargar Página Ahora</span>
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
                    <span className="font-extrabold text-indigo-950 text-sm inline-flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-indigo-600" />
                      <span>¡Nueva versión disponible!</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-indigo-600 text-white font-bold text-[10px]">
                      v{estado.version_remota.sha_corto}
                    </span>
                  </div>
                  <p className="text-indigo-900 font-semibold">
                    “{estado.version_remota.mensaje || 'Actualización de diseño y mejoras'}”
                  </p>
                  <div className="text-[11px] text-indigo-700 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>Publicada: {formatearFecha(estado.version_remota.fecha)}</span>
                    <span>•</span>
                    <span>Instalada: {estado.version_local.sha_corto}</span>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-emerald-950 text-sm inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span>Tu sistema ya está al día</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[10px]">
                      v{estado.version_remota.sha_corto}
                    </span>
                  </div>
                  <p className="text-emerald-900">
                    Último cambio: “{estado.version_remota.mensaje}” ({formatearFecha(estado.version_remota.fecha)})
                  </p>
                </div>
              )}

              {/* Garantía de protección de horarios.db */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <strong className="text-slate-800">Base de datos protegida:</strong> tu archivo <code className="bg-slate-200/70 px-1 rounded">horarios.db</code> jamás se sobrescribe ni se sube a internet, y se respalda automáticamente en <code className="bg-slate-200/70 px-1 rounded">backups/</code> antes de actualizar.
                </div>
              </div>
            </div>
          )}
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
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold shadow-xs transition-all cursor-pointer disabled:opacity-50 ${
                    estado.hay_actualizacion
                      ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                      : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    {aplicando
                      ? 'Actualizando...'
                      : estado.hay_actualizacion
                      ? 'Descargar y Aplicar Actualización'
                      : 'Reinstalar última versión'}
                  </span>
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
