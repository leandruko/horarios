'use client';

import React, { useEffect, useState, useCallback } from 'react';
import HorarioGrid from '../components/HorarioGrid';
import DashboardGestion from '../components/DashboardGestion';
import DatabaseEditor from '../components/DatabaseEditor';
import { GenerarHorarioResponse } from '../types/horario';

const API_BASE = 'http://localhost:8000';

export default function Home() {
  // Vista principal: 'dashboard' (entrada de datos), 'editor' (planilla BD) o 'horario' (grilla generada)
  const [vista, setVista] = useState<'dashboard' | 'editor' | 'horario'>('dashboard');

  const [data, setData] = useState<GenerarHorarioResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  // Cargar horario actual al inicio
  const fetchHorarios = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await fetch(`${API_BASE}/horarios`);
      if (!res.ok) {
        throw new Error(`Error en el servidor: ${res.statusText}`);
      }
      const json: GenerarHorarioResponse = await res.json();
      setData(json);
      // Si ya hay horarios generados, podemos mostrar la grilla por defecto si se desea
    } catch (err: any) {
      console.warn('Backend aún no disponible o sin horario generado:', err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchHorarios();
  }, [fetchHorarios]);

  // Ejecutar el motor de optimización OR-Tools
  const handleGenerarHorario = async () => {
    try {
      setLoading(true);
      setError(null);
      setInfoMessage(null);

      const res = await fetch(`${API_BASE}/generar-horario`, {
        method: 'POST',
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.detail || 'Error al ejecutar el solver de horarios.');
      }

      const json: GenerarHorarioResponse = await res.json();
      setData(json);
      setInfoMessage('¡Horario generado exitosamente por Google OR-Tools CP-SAT sin topes de aula ni profesor!');
      // Cambiar a la vista de horario para apreciar el resultado
      setVista('horario');
    } catch (err: any) {
      setError(err.message || 'Error al conectar con la API de optimización.');
    } finally {
      setLoading(false);
    }
  };

  // Corregir conflictos automáticamente y generar horario
  const handleAutoAjustarYGenerar = async () => {
    try {
      setLoading(true);
      setError(null);
      setInfoMessage(null);

      const res = await fetch(`${API_BASE}/auto-ajustar-conflictos`, {
        method: 'POST',
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.detail || 'Error al auto-ajustar conflictos.');
      }

      const json = await res.json();
      setData(json);
      setInfoMessage(json.message || '¡Conflictos corregidos y horario generado exitosamente!');
      setVista('horario');
    } catch (err: any) {
      setError(err.message || 'Error al auto-ajustar conflictos.');
    } finally {
      setLoading(false);
    }
  };

  // Cargar datos demo en la base de datos
  const handleSeedDemo = async () => {
    try {
      setLoading(true);
      setError(null);
      setInfoMessage(null);

      const res = await fetch(`${API_BASE}/seed-demo-data`, {
        method: 'POST',
      });

      if (!res.ok) {
        throw new Error('Error al inicializar datos de prueba en la base de datos.');
      }

      const seedResult = await res.json();
      setInfoMessage(
        `Datos de prueba cargados: ${seedResult.profesores_creados} profesores, ${seedResult.cursos_creados} cursos y ${seedResult.cargas_creadas} cargas con co-docencia PIE.`
      );

      // Inmediatamente generar horario para que todo esté listo
      const resGen = await fetch(`${API_BASE}/generar-horario`, { method: 'POST' });
      if (resGen.ok) {
        const jsonGen: GenerarHorarioResponse = await resGen.json();
        setData(jsonGen);
      }
    } catch (err: any) {
      setError(err.message || 'Error al comunicarse con el backend.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-slate-100/70 pb-16">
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
          </div>
        </div>
      </header>

      {/* Alertas Globales */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 space-y-3">
        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-sm flex flex-col gap-3 shadow-xs">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <span className="font-bold block text-rose-900">⚠️ Atención — Diagnóstico de Conflictos en el Horario:</span>
                <div className="whitespace-pre-line text-xs sm:text-sm leading-relaxed text-rose-800">
                  {error}
                </div>
              </div>
              <button
                onClick={() => setError(null)}
                className="text-rose-500 hover:text-rose-700 font-semibold text-xs shrink-0"
              >
                Cerrar
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-rose-200/70">
              <button
                onClick={handleAutoAjustarYGenerar}
                disabled={loading}
                className="px-3.5 py-1.5 bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white font-bold text-xs rounded-lg shadow-xs transition-all cursor-pointer"
              >
                {loading ? 'Ajustando y Generando...' : '🔧 Corregir Conflictos Automáticamente y Generar Horario'}
              </button>
              <span className="text-[11px] text-rose-700">
                Ajusta automáticamente los cursos o asignaturas que exceden el límite de bloques de su jornada y vuelve a generar el horario.
              </span>
            </div>
          </div>
        )}

        {infoMessage && (
          <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-sm flex items-start justify-between gap-4 shadow-xs">
            <div className="flex items-start gap-2">
              <span className="font-bold">✓</span>
              <span className="whitespace-pre-line text-xs sm:text-sm leading-relaxed">{infoMessage}</span>
            </div>
            <button
              onClick={() => setInfoMessage(null)}
              className="text-emerald-500 hover:text-emerald-700 font-semibold text-xs shrink-0"
            >
              Cerrar
            </button>
          </div>
        )}
      </div>

      {/* Vistas */}
      <div className="mt-2">
        {vista === 'dashboard' ? (
          <DashboardGestion
            apiBaseUrl={API_BASE}
            onGenerarHorarioYVer={handleGenerarHorario}
            onSeedDemo={handleSeedDemo}
            isLoading={loading}
          />
        ) : vista === 'editor' ? (
          <DatabaseEditor
            apiBaseUrl={API_BASE}
            onDataChange={fetchHorarios}
            onGenerarHorario={handleGenerarHorario}
          />
        ) : (
          <HorarioGrid
            data={data}
            isLoading={loading}
            onGenerarHorario={handleGenerarHorario}
            onSeedDemo={handleSeedDemo}
            apiBaseUrl={API_BASE}
          />
        )}
      </div>
    </main>
  );
}
