'use client';

import React, { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import {
  X,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Lock,
  ArrowRight,
  Wrench,
  Rocket,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { PrechequeoResponse, PrechequeoProblema } from '../types/horario';

interface ModalPrechequeoProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
  onNavegarSeccion?: (seccion: string) => void;
  onGenerarDespues?: () => void;
  onRecargar?: () => void | Promise<void>;
}

const ETIQUETA_SECCION: Record<string, string> = {
  cursos: 'Ir a Cursos',
  docentes: 'Ir a Docentes',
  cargas: 'Ir a Cargas Horarias',
  electivos: 'Ir a Electivos y PIE',
  horarios: 'Ver en Grilla',
};

const ETIQUETA_CATEGORIA: Record<string, string> = {
  CURSO: 'Curso',
  DOCENTE: 'Docente',
  ELECTIVO: 'Electivos',
  BLOQUE_FIJO: 'Candado',
  PIE: 'PIE',
};

export const ModalPrechequeo: React.FC<ModalPrechequeoProps> = ({
  isOpen,
  onClose,
  apiBaseUrl = '/api-backend',
  onNavegarSeccion,
  onGenerarDespues,
  onRecargar,
}) => {
  const [cargando, setCargando] = useState<boolean>(false);
  const [autoCorrigiendo, setAutoCorrigiendo] = useState<boolean>(false);
  const [resultado, setResultado] = useState<PrechequeoResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const ejecutarPrechequeo = useCallback(async () => {
    setCargando(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${apiBaseUrl}/horarios/prechequeo`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 404) {
          throw new Error(
            'El ejecutable Horarios_ALafken.exe instalado en este PC es una versión anterior y aún no incluye el motor de Pre-chequeo. Reemplaza la carpeta del portable con el nuevo Horarios_ALafken_Portable.zip (conservando tu horarios.db).'
          );
        }
        throw new Error(json.detail || 'No se pudo ejecutar el pre-chequeo.');
      }
      setResultado(json);
    } catch (err: any) {
      setErrorMsg(err.message || 'Error al analizar factibilidad.');
    } finally {
      setCargando(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    if (isOpen) {
      ejecutarPrechequeo();
    }
  }, [isOpen, ejecutarPrechequeo]);

  const handleAutoCorregir = async () => {
    const toastId = toast.loading('Ajustando conflictos detectados automáticamente...');
    setAutoCorrigiendo(true);
    try {
      const res = await fetch(`${apiBaseUrl}/horarios/auto-corregir-conflictos`, {
        method: 'POST',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json.detail || 'No se pudieron corregir los conflictos.');
      }
      toast.success(json.message || 'Conflictos ajustados.', { id: toastId });
      if (onRecargar) await onRecargar();
      await ejecutarPrechequeo();
    } catch (err: any) {
      toast.error(err.message || 'Error al auto-corregir.', { id: toastId });
    } finally {
      setAutoCorrigiendo(false);
    }
  };

  const handleIrASeccion = (p: PrechequeoProblema) => {
    onClose();
    if (onNavegarSeccion && p.seccion_destino) {
      onNavegarSeccion(p.seccion_destino);
    }
  };

  if (!isOpen) return null;

  const errores = (resultado?.problemas || []).filter((p) => p.severidad === 'ERROR');
  const advertencias = (resultado?.problemas || []).filter((p) => p.severidad === 'ADVERTENCIA');

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden">
        {/* Cabecera */}
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                resultado && !resultado.factible_preliminar
                  ? 'bg-rose-600 text-white'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {resultado && !resultado.factible_preliminar ? (
                <ShieldAlert className="w-4 h-4" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Pre-chequeo Inteligente de Factibilidad
              </h3>
              <p className="text-[11px] text-slate-500">
                Valida jornadas, disponibilidad docente, PIE, electivos y bloques con candado antes de generar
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

        {/* Cuerpo */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs flex-1">
          {cargando && (
            <div className="py-10 text-center space-y-2">
              <Loader2 className="w-7 h-7 text-indigo-600 animate-spin mx-auto" />
              <p className="font-semibold text-slate-700">
                Analizando cursos, docentes, disponibilidad y candados...
              </p>
            </div>
          )}

          {!cargando && errorMsg && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
              <strong>Error:</strong> {errorMsg}
            </div>
          )}

          {!cargando && resultado && (
            <>
              {/* Resumen de KPIs */}
              <div className="grid grid-cols-3 gap-2.5">
                <div
                  className={`p-3 rounded-xl border ${
                    resultado.total_errores > 0
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-75">
                    Errores críticos
                  </div>
                  <div className="text-xl font-black mt-0.5">{resultado.total_errores}</div>
                </div>
                <div className="p-3 rounded-xl border bg-amber-50 border-amber-200 text-amber-900">
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-75">
                    Advertencias
                  </div>
                  <div className="text-xl font-black mt-0.5">{resultado.total_advertencias}</div>
                </div>
                <div className="p-3 rounded-xl border bg-indigo-50 border-indigo-200 text-indigo-900">
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-75 flex items-center gap-1">
                    <Lock className="w-3 h-3" /> Fijados
                  </div>
                  <div className="text-xl font-black mt-0.5">{resultado.bloques_fijos_count}</div>
                </div>
              </div>

              {/* Estado general */}
              {resultado.factible_preliminar ? (
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 flex items-start gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-extrabold text-sm">
                      ¡Todo listo para generar el horario sin topes matemáticos!
                    </div>
                    <p className="text-[11px] text-emerald-800 mt-0.5">
                      No se detectaron conflictos críticos en jornadas, docentes ni electivos.
                      {resultado.bloques_fijos_count > 0 &&
                        ` Se respetarán tus ${resultado.bloques_fijos_count} bloque(s) fijado(s) con candado.`}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-950 flex items-start gap-2.5">
                  <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-extrabold text-sm">
                      Se detectaron {resultado.total_errores} problema(s) que impiden generar el horario
                    </div>
                    <p className="text-[11px] text-rose-800 mt-0.5">
                      Revisa cada punto abajo y corrígelo antes de ejecutar el motor, o prueba la corrección automática.
                    </p>
                  </div>
                </div>
              )}

              {/* Lista de Errores Críticos */}
              {errores.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-rose-700">
                    Errores críticos ({errores.length})
                  </h4>
                  {errores.map((p, idx) => (
                    <div
                      key={`err-${idx}`}
                      className="p-3.5 rounded-xl bg-white border border-rose-200 shadow-2xs space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-800 font-bold text-[10px] uppercase">
                            {ETIQUETA_CATEGORIA[p.categoria] || p.categoria}
                          </span>
                          <span className="font-extrabold text-slate-900">{p.titulo}</span>
                        </div>
                        {onNavegarSeccion && (
                          <button
                            type="button"
                            onClick={() => handleIrASeccion(p)}
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 font-bold text-[11px] border border-rose-200 cursor-pointer"
                          >
                            <span>{ETIQUETA_SECCION[p.seccion_destino] || 'Ir a corregir'}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                      <p className="text-slate-600 text-[11px] leading-relaxed">{p.detalle}</p>
                      <p className="text-emerald-800 bg-emerald-50 border border-emerald-100 rounded-lg px-2.5 py-1.5 text-[11px] font-medium">
                        <strong>Solución sugerida:</strong> {p.solucion}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {/* Lista de Advertencias */}
              {advertencias.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-[11px] font-extrabold uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>Advertencias ({advertencias.length}) — no impiden generar</span>
                  </h4>
                  <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                    {advertencias.map((p, idx) => (
                      <div
                        key={`warn-${idx}`}
                        className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 flex items-start justify-between gap-2"
                      >
                        <div className="space-y-0.5">
                          <div className="font-bold text-amber-950">{p.titulo}</div>
                          <div className="text-[11px] text-amber-900/90">{p.detalle}</div>
                        </div>
                        {onNavegarSeccion && (
                          <button
                            type="button"
                            onClick={() => handleIrASeccion(p)}
                            className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-amber-100 text-amber-900 font-bold text-[10px] border border-amber-200 cursor-pointer"
                          >
                            <span>{ETIQUETA_SECCION[p.seccion_destino] || 'Revisar'}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Pie de acciones */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={ejecutarPrechequeo}
            disabled={cargando || autoCorrigiendo}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${cargando ? 'animate-spin' : ''}`} />
            <span>Volver a analizar</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {resultado && !resultado.factible_preliminar && (
              <button
                type="button"
                onClick={handleAutoCorregir}
                disabled={autoCorrigiendo}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>{autoCorrigiendo ? 'Corrigiendo...' : 'Auto-corregir conflictos'}</span>
              </button>
            )}

            {resultado && resultado.factible_preliminar && onGenerarDespues && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onGenerarDespues();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-extrabold shadow-xs cursor-pointer"
              >
                <Rocket className="w-3.5 h-3.5" />
                <span>Generar Horario Ahora</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 rounded-xl text-xs font-bold cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ModalPrechequeo;
