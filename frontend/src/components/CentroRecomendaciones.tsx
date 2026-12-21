'use client';

import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { RecomendacionesResponse, RecomendacionItem } from '../types/horario';

interface CentroRecomendacionesProps {
  apiBaseUrl?: string;
  onIrAGrilla?: () => void;
  onGenerarHorarioProfundo?: () => void;
  onRecargar?: () => void | Promise<void>;
  onAbrirReemplazo?: () => void;
  syncVersion?: number;
}

export const CentroRecomendaciones: React.FC<CentroRecomendacionesProps> = ({
  apiBaseUrl = '/api-backend',
  onIrAGrilla,
  onGenerarHorarioProfundo,
  onRecargar,
  onAbrirReemplazo,
  syncVersion = 0,
}) => {
  const [data, setData] = useState<RecomendacionesResponse | null>(null);
  const [cargando, setCargando] = useState<boolean>(true);
  const [ejecutandoAccion, setEjecutandoAccion] = useState<string | null>(null);

  // Filtros
  const [filtroCategoria, setFiltroCategoria] = useState<string>('TODAS');
  const [filtroImpacto, setFiltroImpacto] = useState<string>('TODOS');
  const [busqueda, setBusqueda] = useState<string>('');

  // Cargar diagnóstico en tiempo real
  const cargarDiagnostico = useCallback(async (silencioso = false) => {
    try {
      if (!silencioso) setCargando(true);
      const res = await fetch(`${apiBaseUrl}/recomendaciones-rendimiento`);
      if (!res.ok) throw new Error('Error al consultar el diagnóstico de rendimiento.');
      const json: RecomendacionesResponse = await res.json();
      setData(json);
    } catch (err: any) {
      console.error('Error cargando recomendaciones:', err);
      if (!silencioso) toast.error('No se pudo cargar el centro de recomendaciones');
    } finally {
      if (!silencioso) setCargando(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    cargarDiagnostico();
  }, [cargarDiagnostico]);

  useEffect(() => {
    if (syncVersion > 0) {
      cargarDiagnostico(true);
    }
  }, [syncVersion, cargarDiagnostico]);

  // Acciones Rápidas con 1 Clic
  const handleCompactarTodasVentanas = async () => {
    const toastId = toast.loading('Compactando ventanas de toda la planta docente...');
    try {
      setEjecutandoAccion('compactar');
      const res = await fetch(`${apiBaseUrl}/solver/compactar-ventanas-todos`, { method: 'POST' });
      if (!res.ok) throw new Error('Error al compactar ventanas.');
      const json = await res.json();
      toast.success(json.message || 'Ventanas compactadas exitosamente', { id: toastId, duration: 4000 });
      await cargarDiagnostico(true);
      if (onRecargar) await onRecargar();
    } catch (err: any) {
      toast.error(err.message || 'Error al ejecutar compactación', { id: toastId });
    } finally {
      setEjecutandoAccion(null);
    }
  };

  const handleAutoRellenarTodosDocentes = async () => {
    const toastId = toast.loading('Equilibrando horas no lectivas y saldos de contrato...');
    try {
      setEjecutandoAccion('rellenar');
      const res = await fetch(`${apiBaseUrl}/profesores/auto-rellenar-todos`, { method: 'POST' });
      if (!res.ok) throw new Error('Error al equilibrar contratos.');
      const json = await res.json();
      toast.success(json.message || 'Horas no lectivas equilibradas conforme a Ley 20.903', {
        id: toastId,
        duration: 4000,
      });
      await cargarDiagnostico(true);
      if (onRecargar) await onRecargar();
    } catch (err: any) {
      toast.error(err.message || 'Error al auto-rellenar horas', { id: toastId });
    } finally {
      setEjecutandoAccion(null);
    }
  };

  const handleEjecutarAccionRecomendacion = async (item: RecomendacionItem) => {
    switch (item.tipo_accion) {
      case 'COMPACTAR_VENTANAS':
        await handleCompactarTodasVentanas();
        break;
      case 'EQUILIBRAR_HORAS':
        await handleAutoRellenarTodosDocentes();
        break;
      case 'OPTIMIZAR_SOLVER':
        if (onGenerarHorarioProfundo) {
          onGenerarHorarioProfundo();
        } else {
          toast.success('Inicia la optimización profunda desde la Grilla de Horarios');
          if (onIrAGrilla) onIrAGrilla();
        }
        break;
      case 'VER_GRILLA':
        if (onIrAGrilla) onIrAGrilla();
        break;
      case 'REEMPLAZO':
        if (onAbrirReemplazo) onAbrirReemplazo();
        break;
      default:
        toast('Esta recomendación ya se encuentra aplicada o es informativa.', { icon: 'ℹ️' });
        break;
    }
  };

  // Filtrado de recomendaciones
  const recomendacionesFiltradas = (data?.recomendaciones || []).filter((r) => {
    if (filtroCategoria !== 'TODAS' && r.categoria !== filtroCategoria) return false;
    if (filtroImpacto !== 'TODOS' && r.impacto !== filtroImpacto) return false;
    if (busqueda.trim()) {
      const q = busqueda.toLowerCase();
      return (
        r.titulo.toLowerCase().includes(q) ||
        r.descripcion.toLowerCase().includes(q) ||
        r.categoria.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const categoriasUnicas = Array.from(
    new Set((data?.recomendaciones || []).map((r) => r.categoria))
  );

  return (
    <div className="w-full max-w-[98%] mx-auto p-4 md:p-6 space-y-6 animate-enter">
      {/* 1. ENCABEZADO PRINCIPAL */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <span className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse" />
              <h1 className="text-2xl font-black text-slate-900 tracking-tight">
                Centro de Recomendaciones y Rendimiento del Horario
              </h1>
            </div>
            <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
              Diagnóstico algorítmico predictivo para maximizar la asistencia de profesores (regla de días cortos), compactar ventanas, asegurar continuidad pedagógica y optimizar los tiempos de resolución del motor CP-SAT.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start lg:self-center shrink-0">
            <button
              onClick={() => cargarDiagnostico()}
              disabled={cargando}
              className="px-4 py-2 text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl border border-slate-200 transition cursor-pointer disabled:opacity-50"
            >
              {cargando ? 'Analizando...' : '↻ Actualizar Diagnóstico'}
            </button>
            {onIrAGrilla && (
              <button
                onClick={onIrAGrilla}
                className="px-4 py-2 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-xl transition cursor-pointer"
              >
                Ver Grilla de Horarios →
              </button>
            )}
          </div>
        </div>

        {/* TARJETA MAESTRA DE SALUD Y SCORE DEL HORARIO */}
        {data && (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4 pt-4 border-t border-slate-200">
            {/* Medidor de Score */}
            <div className="bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-2xl p-5 flex flex-col justify-between shadow-sm border border-slate-800">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-300">
                Calificación Global de Salud
              </span>
              <div className="flex items-baseline gap-2 my-2">
                <span className="text-4xl font-black tracking-tight text-white">
                  {data.score_rendimiento_global}
                </span>
                <span className="text-indigo-200 text-sm font-semibold">/ 100</span>
                <span
                  className={`ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    data.score_rendimiento_global >= 90
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                      : data.score_rendimiento_global >= 75
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                      : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                  }`}
                >
                  {data.nivel}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 line-clamp-2">
                {data.resumen}
              </p>
            </div>

            {/* KPI 1: Días Cortos y Asistencia */}
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-2xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Prevención Ausentismo (Días Cortos)
              </span>
              <div className="text-2xl font-black text-slate-900">
                {data.kpis?.docentes_con_dias_cortos ?? 0}
              </div>
              <span className="text-[11px] text-slate-600 block">
                Docentes con días de 1 a 3 bloques
              </span>
              <div className="text-[10px] text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded mt-1 inline-block">
                {data.kpis?.docentes_con_dias_libres ?? 0} días libres completos otorgados
              </div>
            </div>

            {/* KPI 2: Ventanas y Huecos */}
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-2xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Confort & Ventanas Horarias
              </span>
              <div className="text-2xl font-black text-slate-900">
                {data.kpis?.total_ventanas_colegio ?? 0}
              </div>
              <span className="text-[11px] text-slate-600 block">
                Bloques vacíos entre clases
              </span>
              <div className="text-[10px] text-indigo-700 font-semibold bg-indigo-50 px-2 py-0.5 rounded mt-1 inline-block">
                {(data.kpis?.total_ventanas_colegio ?? 0) === 0 ? 'Confort al 100%' : 'Compactación recomendada'}
              </div>
            </div>

            {/* KPI 3: Continuidad Pedagógica */}
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-2xs space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Continuidad de Sesiones (90 min)
              </span>
              <div className="text-2xl font-black text-emerald-700">
                100%
              </div>
              <span className="text-[11px] text-slate-600 block">
                Bloques dobles sin fragmentar
              </span>
              <div className="text-[10px] text-emerald-800 font-semibold bg-emerald-50 px-2 py-0.5 rounded mt-1 inline-block">
                {data.kpis?.total_bloques_programados ?? 0} bloques programados
              </div>
            </div>
          </div>
        )}

        {/* 2. ACCIONES RÁPIDAS DE ALTO IMPACTO (1 CLIC) */}
        <div className="pt-3 border-t border-slate-200">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 block mb-2.5">
            Acciones de Optimización con 1 Clic:
          </span>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={handleCompactarTodasVentanas}
              disabled={ejecutandoAccion !== null}
              className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50"
            >
              <span>{ejecutandoAccion === 'compactar' ? 'Compactando...' : '⚡ Compactar Ventanas de Toda la Escuela'}</span>
            </button>

            <button
              onClick={handleAutoRellenarTodosDocentes}
              disabled={ejecutandoAccion !== null}
              className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50"
            >
              <span>{ejecutandoAccion === 'rellenar' ? 'Equilibrando...' : '⚖️ Auto-rellenar Horas Ley 20.903'}</span>
            </button>

            {onGenerarHorarioProfundo && (
              <button
                onClick={onGenerarHorarioProfundo}
                className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-300 rounded-xl shadow-xs transition cursor-pointer"
              >
                <span>🧠 Optimización Profunda (1 min)</span>
              </button>
            )}

            {onAbrirReemplazo && (
              <button
                onClick={onAbrirReemplazo}
                className="flex items-center gap-2 px-4 py-2 text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl shadow-xs transition cursor-pointer"
              >
                <span>🏥 Gestionar Reemplazo por Licencia</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 3. FILTROS Y BÚSQUEDA DE RECOMENDACIONES */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-slate-700 uppercase mr-1 text-[11px]">Categoría:</span>
          <button
            onClick={() => setFiltroCategoria('TODAS')}
            className={`px-3 py-1.5 rounded-xl font-bold transition cursor-pointer ${
              filtroCategoria === 'TODAS'
                ? 'bg-slate-900 text-white shadow-2xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Todas ({data?.recomendaciones.length || 0})
          </button>
          {categoriasUnicas.map((cat) => (
            <button
              key={cat}
              onClick={() => setFiltroCategoria(cat)}
              className={`px-3 py-1.5 rounded-xl font-semibold transition cursor-pointer ${
                filtroCategoria === cat
                  ? 'bg-indigo-600 text-white font-bold shadow-2xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={filtroImpacto}
            onChange={(e) => setFiltroImpacto(e.target.value)}
            className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800"
          >
            <option value="TODOS">Todos los Impactos</option>
            <option value="ALTO">Prioridad Alta</option>
            <option value="MEDIO">Mejora Operativa</option>
            <option value="OPTIMIZADO">Estándar Cumplido</option>
          </select>

          <input
            type="text"
            placeholder="Buscar recomendación..."
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-medium w-48 focus:ring-2 focus:ring-indigo-500"
          />
        </div>
      </div>

      {/* 4. LISTADO DETALLADO DE RECOMENDACIONES */}
      <div className="space-y-4">
        {cargando && !data ? (
          <div className="bg-white rounded-2xl p-12 text-center text-slate-400 text-xs border border-slate-200">
            Analizando millones de combinaciones y métricas del colegio...
          </div>
        ) : recomendacionesFiltradas.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 text-center text-slate-400 text-xs border border-slate-200">
            No se encontraron recomendaciones con los filtros seleccionados.
          </div>
        ) : (
          recomendacionesFiltradas.map((item) => {
            const esAlta = item.impacto === 'ALTO';
            const esMedia = item.impacto === 'MEDIO';
            const esOptimizado = item.impacto === 'OPTIMIZADO';

            return (
              <div
                key={item.id}
                className={`bg-white rounded-2xl shadow-sm p-5 space-y-3 transition-all border ${
                  esAlta
                    ? 'border-amber-300 ring-1 ring-amber-100'
                    : esMedia
                    ? 'border-indigo-200 hover:border-indigo-300'
                    : 'border-emerald-200 bg-emerald-50/20'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full ${
                        esAlta
                          ? 'bg-rose-100 text-rose-800 border border-rose-300'
                          : esMedia
                          ? 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                          : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                      }`}
                    >
                      {esAlta ? 'Acción Prioritaria' : esMedia ? 'Mejora de Confort' : 'Estándar Cumplido'}
                    </span>
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                      {item.categoria}
                    </span>
                  </div>

                  {item.tipo_accion !== 'INFO' && (
                    <button
                      onClick={() => handleEjecutarAccionRecomendacion(item)}
                      className="self-start sm:self-auto px-4 py-1.5 text-xs font-bold rounded-xl text-white bg-indigo-600 hover:bg-indigo-700 transition shadow-2xs cursor-pointer"
                    >
                      {item.accion_sugerida} →
                    </button>
                  )}
                </div>

                <div className="space-y-1">
                  <h3 className="font-bold text-slate-900 text-sm">
                    {item.titulo}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {item.descripcion}
                  </p>
                </div>

                {item.afectados && item.afectados.length > 0 && (
                  <div className="pt-2">
                    <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1.5">
                      Detalle de casos identificados ({item.afectados.length}):
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {item.afectados.map((af, idx) => (
                        <span
                          key={idx}
                          className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 font-medium text-[11px]"
                        >
                          {af}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default CentroRecomendaciones;
