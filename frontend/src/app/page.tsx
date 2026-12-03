'use client';

import React, { useEffect, useState, useCallback } from 'react';
import toast, { Toaster } from 'react-hot-toast';
import HorarioGrid from '../components/HorarioGrid';
import DashboardGestion from '../components/DashboardGestion';
import DatabaseEditor from '../components/DatabaseEditor';
import AuditoriaVentanas from '../components/AuditoriaVentanas';
import AuditoriaNormativa from '../components/AuditoriaNormativa';
import { CentroRecomendaciones } from '../components/CentroRecomendaciones';
import ModalActualizacion from '../components/ModalActualizacion';
import { GenerarHorarioResponse } from '../types/horario';

// En local usa el proxy relativo /api-backend si no está definido NEXT_PUBLIC_API_BASE
// Esto permite que al navegar mediante túneles (Cloudflare, Ngrok, etc.) o red local, todas las peticiones a la BD sigan funcionando sin problema
const API_BASE = process.env.NEXT_PUBLIC_API_BASE || '/api-backend';

export default function Home() {
  // Flujo principal en 3 etapas claras:
  // 1. 'configurar' (Asistente paso a paso o Modo Planilla Masiva)
  // 2. 'horarios'   (Grilla interactiva de cursos/docentes y exportación Excel)
  // 3. 'auditoria'  (Confort & Ventanas, Normativa MINEDUC y Recomendaciones IA)
  const [etapa, setEtapa] = useState<'configurar' | 'horarios' | 'auditoria'>('configurar');
  const [modoConfig, setModoConfig] = useState<'asistente' | 'planilla'>('asistente');
  const [subAuditoria, setSubAuditoria] = useState<'ventanas' | 'normativa' | 'recomendaciones'>('ventanas');
  const [mostrarActualizacion, setMostrarActualizacion] = useState<boolean>(false);
  const [hayUpdateDisponible, setHayUpdateDisponible] = useState<boolean>(false);

  const [data, setData] = useState<GenerarHorarioResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  // Chequeo silencioso de actualizaciones al abrir la plataforma (no molesta si no hay internet)
  useEffect(() => {
    fetch(`${API_BASE}/sistema/verificar-actualizacion`)
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => {
        if (info && info.hay_actualizacion) {
          setHayUpdateDisponible(true);
        }
      })
      .catch(() => {});
  }, []);

  // Cargar horario actual al inicio
  const fetchHorarios = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch(`${API_BASE}/horarios`);
      if (!res.ok) {
        throw new Error(`Error en el servidor: ${res.statusText}`);
      }
      const json: GenerarHorarioResponse = await res.json();
      setData(json);
    } catch (err: any) {
      console.warn('Backend aún no disponible o sin horario generado:', err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHorarios();
  }, [fetchHorarios]);

  // Corregir conflictos automáticamente y generar horario
  const handleAutoAjustarYGenerar = async () => {
    const toastId = toast.loading('Ajustando topes automáticamente y regenerando horario...');
    try {
      setLoading(true);

      const res = await fetch(`${API_BASE}/auto-ajustar-conflictos`, {
        method: 'POST',
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.detail || 'Error al auto-ajustar conflictos.');
      }

      const json = await res.json();
      setData(json);
      toast.success(json.message || '¡Conflictos corregidos y horario generado con éxito!', {
        id: toastId,
        duration: 5500,
      });
      setEtapa('horarios');
    } catch (err: any) {
      const msg = err.message || 'Error al auto-ajustar conflictos.';
      toast.error(msg, { id: toastId, duration: 6000 });
    } finally {
      setLoading(false);
    }
  };

  // Pipeline integral de autoconfiguración del colegio y generación sin ventanas
  const handleAutoConfigurarTodo = async () => {
    const toastId = toast.loading('Autoconfigurando colegio (horas no lectivas, topes y jornada JEC) y resolviendo horario...');
    try {
      setLoading(true);

      const res = await fetch(`${API_BASE}/auto-configurar-todo`, {
        method: 'POST',
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.detail || 'Error al autoconfigurar el colegio.');
      }

      const json = await res.json();
      setData(json);
      toast.success(json.message || '¡Colegio autoconfigurado y horario generado al 100%!', {
        id: toastId,
        duration: 5500,
      });
      setEtapa('horarios');
    } catch (err: any) {
      const msg = err.message || 'Error al autoconfigurar.';
      toast.error(msg, { id: toastId, duration: 6000 });
    } finally {
      setLoading(false);
    }
  };

  // Ejecutar el motor de optimización OR-Tools
  const handleGenerarHorario = async () => {
    const toastId = toast.loading('Calculando combinación óptima de horarios con Google OR-Tools...');
    try {
      setLoading(true);

      const res = await fetch(`${API_BASE}/generar-horario`, {
        method: 'POST',
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.detail || 'Error al ejecutar el solver de horarios.');
      }

      const json: GenerarHorarioResponse = await res.json();
      setData(json);
      const exitoMsg = `¡Horario generado exitosamente (${json.total_bloques_programados} bloques programados)!`;
      toast.success(exitoMsg, { id: toastId, duration: 4500 });
      setEtapa('horarios');
    } catch (err: any) {
      const msg = err.message || 'Error al conectar con la API de optimización.';
      toast.dismiss(toastId);
      toast.custom(
        (t) => (
          <div
            className={`${
              t.visible ? 'animate-enter' : 'animate-leave'
            } max-w-lg w-full bg-rose-950 text-rose-50 border border-rose-600 rounded-2xl shadow-2xl p-4 pointer-events-auto flex flex-col gap-3`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <span className="font-bold text-xs uppercase tracking-wider text-rose-300 block">
                  Diagnóstico de Conflictos en el Horario
                </span>
                <div className="whitespace-pre-line text-xs leading-relaxed text-rose-100 max-h-56 overflow-y-auto pr-1">
                  {msg}
                </div>
              </div>
              <button
                onClick={() => toast.dismiss(t.id)}
                className="text-rose-300 hover:text-white font-bold text-xs px-2 py-1 rounded cursor-pointer"
              >
                ✕
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-rose-800/80">
              <button
                onClick={() => {
                  toast.dismiss(t.id);
                  handleAutoAjustarYGenerar();
                }}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs rounded-lg shadow-sm transition-all cursor-pointer"
              >
                Corregir Conflictos y Generar
              </button>
              <button
                onClick={() => toast.dismiss(t.id)}
                className="text-[11px] text-rose-300 hover:text-white font-semibold cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        ),
        { duration: 15000 }
      );
    } finally {
      setLoading(false);
    }
  };

  // Ejecutar optimización profunda de 60 segundos evaluando miles de combinaciones
  const handleGenerarHorarioProfundo = async () => {
    const toastId = toast.loading('Iniciando exploración profunda de combinaciones (1 minuto)...');
    try {
      setLoading(true);

      const res = await fetch(`${API_BASE}/generar-horario-async?segundos=60`, {
        method: 'POST',
      });

      if (!res.ok) {
        throw new Error('No se pudo iniciar la optimización asíncrona.');
      }

      const { job_id } = await res.json();
      const startTime = Date.now();

      // Polling cada 2 segundos mostrando avance en tiempo real
      await new Promise<void>((resolve, reject) => {
        const interval = setInterval(async () => {
          try {
            const statusRes = await fetch(`${API_BASE}/generar-horario-status/${job_id}`);
            if (!statusRes.ok) return;
            const statusJson = await statusRes.json();

            const transcurridos = Math.min(60, Math.floor((Date.now() - startTime) / 1000));
            toast.loading(`Explorando miles de combinaciones con OR-Tools... (${transcurridos}s / 60s)`, { id: toastId });

            if (statusJson.estado === 'COMPLETED') {
              clearInterval(interval);
              setData(statusJson.resultado);
              toast.success('¡Optimización profunda completada! Se evaluaron miles de combinaciones alcanzando máxima compactación.', {
                id: toastId,
                duration: 5500,
              });
              setLoading(false);
              setEtapa('horarios');
              resolve();
            } else if (statusJson.estado === 'ERROR') {
              clearInterval(interval);
              setLoading(false);
              toast.dismiss(toastId);
              const errMsg = statusJson.error || 'Error durante la optimización.';
              toast.custom(
                (t) => (
                  <div
                    className={`${
                      t.visible ? 'animate-enter' : 'animate-leave'
                    } max-w-lg w-full bg-rose-950 text-rose-50 border border-rose-600 rounded-2xl shadow-2xl p-4 pointer-events-auto flex flex-col gap-3`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <span className="font-bold text-xs uppercase tracking-wider text-rose-300 block">
                          Diagnóstico de Conflictos en el Horario
                        </span>
                        <div className="whitespace-pre-line text-xs leading-relaxed text-rose-100 max-h-56 overflow-y-auto pr-1">
                          {errMsg}
                        </div>
                      </div>
                      <button
                        onClick={() => toast.dismiss(t.id)}
                        className="text-rose-300 hover:text-white font-bold text-xs px-2 py-1 rounded cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-rose-800/80">
                      <button
                        onClick={() => {
                          toast.dismiss(t.id);
                          handleAutoAjustarYGenerar();
                        }}
                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs rounded-lg shadow-sm transition-all cursor-pointer"
                      >
                        Corregir Conflictos y Generar
                      </button>
                      <button
                        onClick={() => toast.dismiss(t.id)}
                        className="text-[11px] text-rose-300 hover:text-white font-semibold cursor-pointer"
                      >
                        Cerrar
                      </button>
                    </div>
                  </div>
                ),
                { duration: 15000 }
              );
              resolve();
            }
          } catch {
            // Reintentar en siguiente ciclo
          }
        }, 2000);
      });
    } catch (err: any) {
      setLoading(false);
      toast.error(err.message || 'Error al conectar con el optimizador.', { id: toastId });
    }
  };

  // Cargar datos demo en la base de datos
  const handleSeedDemo = async () => {
    const toastId = toast.loading('Cargando datos del Colegio Demo A-Lafken...');
    try {
      setLoading(true);

      const res = await fetch(`${API_BASE}/seed-demo-data`, {
        method: 'POST',
      });

      if (!res.ok) {
        throw new Error('Error al inicializar datos de prueba en la base de datos.');
      }

      const seedResult = await res.json();
      const resumenMsg = `Datos cargados: ${seedResult.profesores_creados} profesores, ${seedResult.cursos_creados} cursos y ${seedResult.cargas_creadas} cargas.`;
      toast.success(resumenMsg, { id: toastId, duration: 4500 });

      // Inmediatamente generar horario para que todo esté listo
      const resGen = await fetch(`${API_BASE}/generar-horario`, { method: 'POST' });
      if (resGen.ok) {
        const jsonGen: GenerarHorarioResponse = await resGen.json();
        setData(jsonGen);
      }
    } catch (err: any) {
      const msg = err.message || 'Error al comunicarse con el backend.';
      toast.error(msg, { id: toastId, duration: 4500 });
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-100/70 pb-16">
      {/* Proveedor Global de Notificaciones React Hot Toast */}
      <Toaster
        position="top-right"
        gutter={10}
        toastOptions={{
          duration: 4000,
          style: {
            background: '#0f172a',
            color: '#f8fafc',
            borderRadius: '14px',
            padding: '12px 16px',
            fontSize: '13px',
            fontWeight: 600,
            boxShadow: '0 10px 25px -5px rgba(15, 23, 42, 0.25), 0 8px 10px -6px rgba(15, 23, 42, 0.15)',
            border: '1px solid #334155',
            maxWidth: '430px',
          },
          success: {
            iconTheme: {
              primary: '#10b981',
              secondary: '#ecfdf5',
            },
            style: {
              background: '#064e3b',
              color: '#ecfdf5',
              border: '1px solid #059669',
            },
          },
          error: {
            iconTheme: {
              primary: '#f43f5e',
              secondary: '#fff1f2',
            },
            style: {
              background: '#881337',
              color: '#fff1f2',
              border: '1px solid #e11d48',
            },
          },
          loading: {
            style: {
              background: '#1e1b4b',
              color: '#e0e7ff',
              border: '1px solid #4f46e5',
            },
          },
        }}
      />
      {/* Barra de Navegación Superior */}
      {/* Barra de Navegación Superior Responsiva */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="w-full max-w-[98%] mx-auto px-3 sm:px-6 py-2.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {/* Logo del Colegio */}
            <div className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-lg overflow-hidden bg-white border border-slate-200 shadow-2xs flex items-center justify-center shrink-0">
              <img
                src="Logo.jpg"
                alt="Logo Colegio"
                className="w-full h-full object-contain p-0.5"
                onError={(e) => {
                  const target = e.currentTarget;
                  target.style.display = 'none';
                  if (target.parentElement) {
                    target.parentElement.innerHTML = `
                      <div class="w-full h-full bg-slate-900 flex items-center justify-center text-white font-bold text-sm">
                        AL
                      </div>
                    `;
                  }
                }}
              />
            </div>
            <div className="min-w-0">
              <span className="font-bold text-slate-900 tracking-tight block text-xs sm:text-sm md:text-base leading-tight truncate">
                Colegio A-Lafken • Sistema de Horarios Escolares
              </span>
              <span className="text-[11px] sm:text-xs text-slate-500 font-medium truncate block">
                Educación Parvularia, Básica, Media y EPJA • Decreto 170 • Ley 20.903
              </span>
            </div>
          </div>

          {/* Navegación Principal en 3 Etapas Claras */}
          <nav aria-label="Navegación principal" className="w-full xl:w-auto overflow-x-auto pb-1 xl:pb-0 scrollbar-none">
            <div className="flex items-center bg-slate-100 p-1.5 rounded-xl border border-slate-200 gap-1.5 shrink-0 w-max xl:w-auto">
              <button
                onClick={() => setEtapa('configurar')}
                className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                  etapa === 'configurar'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center ${
                    etapa === 'configurar' ? 'bg-indigo-600 text-white' : 'bg-slate-300/80 text-slate-700'
                  }`}
                >
                  1
                </span>
                <span>Configurar Colegio</span>
              </button>

              <span className="text-slate-300 text-xs select-none hidden sm:inline">→</span>

              <button
                onClick={() => setEtapa('horarios')}
                className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                  etapa === 'horarios'
                    ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center ${
                    etapa === 'horarios' ? 'bg-indigo-600 text-white' : 'bg-slate-300/80 text-slate-700'
                  }`}
                >
                  2
                </span>
                <span>Grilla de Horarios</span>
                {data?.total_bloques_programados ? (
                  <span className="px-1.5 py-0.5 bg-indigo-100 text-indigo-800 rounded-full text-[10px] sm:text-xs font-bold">
                    {data.total_bloques_programados}
                  </span>
                ) : null}
              </button>

              <span className="text-slate-300 text-xs select-none hidden sm:inline">→</span>

              <button
                onClick={() => setEtapa('auditoria')}
                className={`flex items-center gap-2 px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                  etapa === 'auditoria'
                    ? 'bg-white text-emerald-800 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center ${
                    etapa === 'auditoria' ? 'bg-emerald-600 text-white' : 'bg-slate-300/80 text-slate-700'
                  }`}
                >
                  3
                </span>
                <span>Auditoría y Mejoras</span>
              </button>

              <div className="w-px h-5 bg-slate-300/80 mx-0.5 hidden sm:block" />

              <button
                onClick={() => setMostrarActualizacion(true)}
                className={`relative flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer shrink-0 whitespace-nowrap ${
                  hayUpdateDisponible
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                }`}
                title="Buscar y aplicar actualizaciones de diseño y sistema desde GitHub sin borrar horarios.db"
              >
                <span>🔄</span>
                <span>{hayUpdateDisponible ? 'Actualización' : 'Actualizar'}</span>
                {hayUpdateDisponible && (
                  <span className="w-2 h-2 rounded-full bg-amber-300 animate-pulse" />
                )}
              </button>
            </div>
          </nav>
        </div>
      </header>

      {/* Vistas por Etapa */}
      <div className="mt-2">
        {etapa === 'configurar' ? (
          modoConfig === 'asistente' ? (
            <DashboardGestion
              apiBaseUrl={API_BASE}
              onGenerarHorarioYVer={handleGenerarHorario}
              onGenerarHorarioProfundo={handleGenerarHorarioProfundo}
              onAutoConfigurarTodo={handleAutoConfigurarTodo}
              onSeedDemo={handleSeedDemo}
              onAbrirModoPlanilla={() => setModoConfig('planilla')}
              isLoading={loading}
            />
          ) : (
            <div className="w-full max-w-[98%] mx-auto pt-3">
              <div className="mb-3 px-4 py-3 bg-indigo-50 border border-indigo-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs sm:text-sm text-indigo-950">
                  <span className="px-2 py-0.5 bg-indigo-600 text-white rounded-md font-bold text-[11px]">
                    MODO PLANILLA
                  </span>
                  <span className="font-medium">
                    Edición masiva rápida tipo Excel sobre todas las tablas del colegio.
                  </span>
                </div>
                <button
                  onClick={() => setModoConfig('asistente')}
                  className="px-3.5 py-1.5 bg-white hover:bg-indigo-100 text-indigo-800 border border-indigo-300 rounded-lg text-xs font-bold shadow-2xs transition-all cursor-pointer"
                >
                  ← Volver al Asistente Paso a Paso
                </button>
              </div>
              <DatabaseEditor
                apiBaseUrl={API_BASE}
                onDataChange={fetchHorarios}
                onGenerarHorario={handleGenerarHorario}
              />
            </div>
          )
        ) : etapa === 'horarios' ? (
          <HorarioGrid
            data={data}
            isLoading={loading}
            onGenerarHorario={handleGenerarHorario}
            onGenerarHorarioProfundo={handleGenerarHorarioProfundo}
            onSeedDemo={handleSeedDemo}
            apiBaseUrl={API_BASE}
            onVerAuditoriaVentanas={() => {
              setSubAuditoria('ventanas');
              setEtapa('auditoria');
            }}
            onVerRecomendaciones={() => {
              setSubAuditoria('recomendaciones');
              setEtapa('auditoria');
            }}
            onRecargar={fetchHorarios}
          />
        ) : (
          <div className="w-full max-w-[98%] mx-auto pt-3 space-y-3">
            {/* Sub-navegación de Etapa 3: Auditoría y Mejoras */}
            <div className="px-4 flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center bg-white p-1.5 rounded-xl border border-slate-200 shadow-2xs gap-1 overflow-x-auto max-w-full">
                <button
                  onClick={() => setSubAuditoria('ventanas')}
                  className={`flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    subAuditoria === 'ventanas'
                      ? 'bg-amber-50 text-amber-900 border border-amber-200 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <span>☕</span>
                  <span>Confort & Ventanas</span>
                </button>
                <button
                  onClick={() => setSubAuditoria('normativa')}
                  className={`flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    subAuditoria === 'normativa'
                      ? 'bg-emerald-50 text-emerald-900 border border-emerald-200 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <span>⚖️</span>
                  <span>Normativa MINEDUC</span>
                </button>
                <button
                  onClick={() => setSubAuditoria('recomendaciones')}
                  className={`flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${
                    subAuditoria === 'recomendaciones'
                      ? 'bg-violet-50 text-violet-900 border border-violet-200 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  <span>✨</span>
                  <span>Recomendaciones</span>
                  <span className="px-1.5 py-0.5 bg-violet-100 text-violet-800 rounded-full text-[10px] font-bold">
                    IA
                  </span>
                </button>
              </div>
              <button
                onClick={() => setEtapa('horarios')}
                className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold shadow-2xs transition-all cursor-pointer"
              >
                ← Volver a la Grilla de Horarios
              </button>
            </div>

            {subAuditoria === 'ventanas' ? (
              <AuditoriaVentanas
                data={data}
                apiBaseUrl={API_BASE}
                onIrAGrilla={() => setEtapa('horarios')}
                onRecargar={fetchHorarios}
              />
            ) : subAuditoria === 'normativa' ? (
              <AuditoriaNormativa
                apiBaseUrl={API_BASE}
                onIrAGrilla={() => setEtapa('horarios')}
              />
            ) : (
              <CentroRecomendaciones
                apiBaseUrl={API_BASE}
                onIrAGrilla={() => setEtapa('horarios')}
                onGenerarHorarioProfundo={handleGenerarHorarioProfundo}
                onRecargar={fetchHorarios}
                onAbrirReemplazo={() => setEtapa('horarios')}
              />
            )}
          </div>
        )}
      </div>
      {/* Modal de Actualización Segura desde GitHub */}
      <ModalActualizacion
        isOpen={mostrarActualizacion}
        onClose={() => setMostrarActualizacion(false)}
        apiBaseUrl={API_BASE}
      />
    </main>
  );
}
