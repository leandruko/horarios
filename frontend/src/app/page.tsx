'use client';

import React, { useEffect, useState, useCallback } from 'react';
import toast, { Toaster } from 'react-hot-toast';
import HorarioGrid from '../components/HorarioGrid';
import DashboardGestion from '../components/DashboardGestion';
import DatabaseEditor from '../components/DatabaseEditor';
import AuditoriaVentanas from '../components/AuditoriaVentanas';
import AuditoriaNormativa from '../components/AuditoriaNormativa';
import { GenerarHorarioResponse } from '../types/horario';

// En local usa el proxy relativo /api-backend si no está definido NEXT_PUBLIC_API_BASE
// Esto permite que al navegar mediante túneles (Cloudflare, Ngrok, etc.) o red local, todas las peticiones a la BD sigan funcionando sin problema
const API_BASE = process.env.NEXT_PUBLIC_API_BASE || '/api-backend';

export default function Home() {
  // Vista principal: 'dashboard' (entrada de datos), 'editor' (planilla BD), 'horario' (grilla generada), 'ventanas' (auditoría de confort) o 'normativa' (cumplimiento MINEDUC)
  const [vista, setVista] = useState<'dashboard' | 'editor' | 'horario' | 'ventanas' | 'normativa'>('dashboard');

  const [data, setData] = useState<GenerarHorarioResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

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
      setVista('horario');
    } catch (err: any) {
      const msg = err.message || 'Error al auto-ajustar conflictos.';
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
      setVista('horario');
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
                <span className="font-extrabold text-xs uppercase tracking-wider text-rose-300 block">
                  ⚠️ Diagnóstico de Conflictos en el Horario
                </span>
                <div className="whitespace-pre-line text-xs leading-relaxed text-rose-100 max-h-56 overflow-y-auto pr-1">
                  {msg}
                </div>
              </div>
              <button
                onClick={() => toast.dismiss(t.id)}
                className="text-rose-300 hover:text-white font-bold text-xs px-1.5 py-0.5 rounded cursor-pointer"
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
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-xl shadow transition-all cursor-pointer"
              >
                🔧 Corregir Conflictos Automáticamente y Generar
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
              setVista('horario');
              resolve();
            } else if (statusJson.estado === 'ERROR') {
              clearInterval(interval);
              setLoading(false);
              toast.error(statusJson.error || 'Error durante la optimización.', { id: toastId });
              reject(new Error(statusJson.error));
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
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {/* Logo del Colegio (Reemplazable fácilmente: coloca tu logo en public/logo.png o cambia src) */}
            <div className="relative w-10 h-10 rounded-xl overflow-hidden bg-white border border-slate-200/80 shadow-xs flex items-center justify-center shrink-0">
              <img
                src="Logo.jpg"
                alt="Logo Colegio"
                className="w-full h-full object-contain p-0.5"
                onError={(e) => {
                  // Fallback elegante mientras no exista el archivo logo.png
                  const target = e.currentTarget;
                  target.style.display = 'none';
                  if (target.parentElement) {
                    target.parentElement.innerHTML = `
                      <div class="w-full h-full bg-gradient-to-tr from-indigo-600 via-indigo-700 to-purple-600 flex items-center justify-center text-white font-black text-sm">
                        AL
                      </div>
                    `;
                  }
                }}
              />
            </div>
            <div>
              <span className="font-bold text-slate-900 tracking-tight block text-sm sm:text-base leading-none">
                Colegio A-Lafken • Horarios Escolares
              </span>
              <span className="text-[11px] text-slate-500 font-medium">
                Pre-Kínder a 4° Medio • Co-docencia PIE • Electivos • Decreto 170
              </span>
            </div>
          </div>

          {/* Selector de Vista Principal (Dashboard vs Editor BD vs Horario) */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80 gap-1">
            <button
              onClick={() => setVista('dashboard')}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${vista === 'dashboard'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <span>⚙️ Panel de Gestión</span>
            </button>

            <button
              onClick={() => setVista('editor')}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${vista === 'editor'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <span>🗄️ Editor Rápido BD</span>
            </button>

            <button
              onClick={() => setVista('horario')}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${vista === 'horario'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <span>📅 Grilla de Horarios</span>
              {data?.total_bloques_programados ? (
                <span className="px-1.5 py-0.2 bg-indigo-100 text-indigo-800 rounded-full text-[10px]">
                  {data.total_bloques_programados}
                </span>
              ) : null}
            </button>

            <button
              onClick={() => setVista('ventanas')}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${vista === 'ventanas'
                ? 'bg-white text-amber-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <span>🧘 Confort & Ventanas</span>
            </button>

            <button
              onClick={() => setVista('normativa')}
              className={`flex items-center gap-2 px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${vista === 'normativa'
                ? 'bg-white text-emerald-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <span>🏛️ Normativa MINEDUC</span>
            </button>
          </div>
        </div>
      </header>

      {/* Vistas */}
      <div className="mt-2">
        {vista === 'dashboard' ? (
          <DashboardGestion
            apiBaseUrl={API_BASE}
            onGenerarHorarioYVer={handleGenerarHorario}
            onGenerarHorarioProfundo={handleGenerarHorarioProfundo}
            onSeedDemo={handleSeedDemo}
            isLoading={loading}
          />
        ) : vista === 'editor' ? (
          <DatabaseEditor
            apiBaseUrl={API_BASE}
            onDataChange={fetchHorarios}
            onGenerarHorario={handleGenerarHorario}
          />
        ) : vista === 'horario' ? (
          <HorarioGrid
            data={data}
            isLoading={loading}
            onGenerarHorario={handleGenerarHorario}
            onGenerarHorarioProfundo={handleGenerarHorarioProfundo}
            onSeedDemo={handleSeedDemo}
            apiBaseUrl={API_BASE}
            onVerAuditoriaVentanas={() => setVista('ventanas')}
            onRecargar={fetchHorarios}
          />
        ) : vista === 'ventanas' ? (
          <AuditoriaVentanas
            data={data}
            apiBaseUrl={API_BASE}
            onIrAGrilla={() => setVista('horario')}
            onRecargar={fetchHorarios}
          />
        ) : (
          <AuditoriaNormativa
            apiBaseUrl={API_BASE}
            onIrAGrilla={() => setVista('horario')}
          />
        )}
      </div>
    </main>
  );
}
