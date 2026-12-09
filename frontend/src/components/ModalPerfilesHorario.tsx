'use client';

import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { GitCompare, Layers, Loader2, Search, ArrowRight } from 'lucide-react';
import { PerfilHorario } from '../types/perfil';
import ConfirmModal from './ConfirmModal';

interface DiferenciaVersion {
  tipo_cambio: 'AGREGADO' | 'ELIMINADO' | 'MODIFICADO';
  ambito: string;
  entidad: string;
  dia: string;
  bloque: string;
  antes: string;
  despues: string;
}

interface ResultadoComparacion {
  perfil_a: {
    id: number;
    nombre: string;
    total_bloques: number;
    total_ventanas: number | null;
    score_confort: number | null;
    score_normativa: number | null;
  };
  perfil_b: {
    id: number;
    nombre: string;
    total_bloques: number;
    total_ventanas: number | null;
    score_confort: number | null;
    score_normativa: number | null;
  };
  resumen: {
    total_cambios: number;
    agregados: number;
    eliminados: number;
    modificados: number;
  };
  diferencias: DiferenciaVersion[];
}

interface ModalPerfilesHorarioProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
  onPerfilActivado: () => void | Promise<void>;
}

export const ModalPerfilesHorario: React.FC<ModalPerfilesHorarioProps> = ({
  isOpen,
  onClose,
  apiBaseUrl = '/api-backend',
  onPerfilActivado,
}) => {
  const [perfiles, setPerfiles] = useState<PerfilHorario[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [guardando, setGuardando] = useState<boolean>(false);
  const [activandoId, setActivandoId] = useState<number | null>(null);
  const [perfilAEliminar, setPerfilAEliminar] = useState<PerfilHorario | null>(null);

  // Formulario para guardar versión actual
  const [nombreNuevo, setNombreNuevo] = useState<string>('');
  const [descNueva, setDescNueva] = useState<string>('');

  // Pestaña activa y comparador de versiones
  const [pestana, setPestana] = useState<'lista' | 'comparar'>('lista');
  const [perfilAId, setPerfilAId] = useState<number>(0);
  const [perfilBId, setPerfilBId] = useState<number>(0);
  const [comparando, setComparando] = useState<boolean>(false);
  const [comparacion, setComparacion] = useState<ResultadoComparacion | null>(null);
  const [filtroDiff, setFiltroDiff] = useState<string>('');
  const [soloCursosDiff, setSoloCursosDiff] = useState<boolean>(true);

  const cargarPerfiles = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${apiBaseUrl}/perfiles-horario`);
      if (!res.ok) throw new Error('Error al cargar versiones de horarios.');
      const json: PerfilHorario[] = await res.json();
      setPerfiles(json);
      if (json.length > 0 && perfilAId === 0) {
        setPerfilAId(json[0].id);
        setPerfilBId(json.length > 1 ? json[1].id : 0);
      }
    } catch (err: any) {
      toast.error(err.message || 'Error al conectar con el servidor.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      cargarPerfiles();
    }
  }, [isOpen]);

  const handleGuardarActual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreNuevo.trim()) {
      toast.error('Ingresa un nombre para la versión del horario.');
      return;
    }

    const toastId = toast.loading('Guardando versión actual en la base de datos...');
    try {
      setGuardando(true);
      const res = await fetch(`${apiBaseUrl}/perfiles-horario`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: nombreNuevo.trim(),
          descripcion: descNueva.trim() || undefined,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al guardar la versión.');
      }

      toast.success('¡Versión de horario guardada exitosamente!', { id: toastId, duration: 4000 });
      setNombreNuevo('');
      setDescNueva('');
      await cargarPerfiles();
      await onPerfilActivado();
    } catch (err: any) {
      toast.error(err.message || 'Error al guardar versión.', { id: toastId });
    } finally {
      setGuardando(false);
    }
  };

  const handleActivarPerfil = async (perfil: PerfilHorario) => {
    if (perfil.es_activo) return;

    const toastId = toast.loading(`Restaurando horario '${perfil.nombre}'...`);
    try {
      setActivandoId(perfil.id);
      const res = await fetch(`${apiBaseUrl}/perfiles-horario/${perfil.id}/activar`, {
        method: 'POST',
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al activar el horario.');
      }

      const json = await res.json();
      toast.success(json.message || `¡Horario '${perfil.nombre}' activado exitosamente!`, {
        id: toastId,
        duration: 4500,
      });

      await cargarPerfiles();
      await onPerfilActivado();
    } catch (err: any) {
      toast.error(err.message || 'Error al activar horario.', { id: toastId });
    } finally {
      setActivandoId(null);
    }
  };

  const handleEliminarPerfil = (perfil: PerfilHorario) => {
    if (perfil.es_activo) {
      toast.error('No puedes eliminar el horario activo actualmente.');
      return;
    }
    setPerfilAEliminar(perfil);
  };

  const confirmarEliminacionPerfil = async () => {
    if (!perfilAEliminar) return;
    const perfil = perfilAEliminar;
    setPerfilAEliminar(null);

    const toastId = toast.loading('Eliminando versión...');
    try {
      const res = await fetch(`${apiBaseUrl}/perfiles-horario/${perfil.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al eliminar.');
      }
      toast.success('Versión eliminada correctamente.', { id: toastId });
      await cargarPerfiles();
    } catch (err: any) {
      toast.error(err.message || 'Error al eliminar versión.', { id: toastId });
    }
  };

  const handleComparar = async () => {
    if (!perfilAId) {
      toast.error('Selecciona una versión base para comparar.');
      return;
    }
    if (perfilAId === perfilBId) {
      toast.error('Elige dos versiones distintas (o compara contra el Horario Actual).');
      return;
    }
    setComparando(true);
    try {
      const res = await fetch(
        `${apiBaseUrl}/perfiles-horario/comparar?perfil_a_id=${perfilAId}&perfil_b_id=${perfilBId}`
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'Error al comparar versiones.');
      setComparacion(json);
    } catch (err: any) {
      toast.error(err.message || 'No se pudo comparar las versiones.');
    } finally {
      setComparando(false);
    }
  };

  if (!isOpen) return null;

  const diferenciasFiltradas = (comparacion?.diferencias || []).filter((d) => {
    if (soloCursosDiff && d.ambito !== 'CURSO' && d.ambito !== 'ELECTIVO') return false;
    if (!filtroDiff.trim()) return true;
    const q = filtroDiff.toLowerCase();
    return (
      d.entidad.toLowerCase().includes(q) ||
      d.dia.toLowerCase().includes(q) ||
      d.antes.toLowerCase().includes(q) ||
      d.despues.toLowerCase().includes(q)
    );
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header Modal */}
        <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-sm">
              PH
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Gestor de Versiones y Perfiles de Horario
              </h2>
              <p className="text-xs text-slate-500">
                Guarda instantáneas de horarios para rotar versiones, comparar escenarios o restaurar uno anterior.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-200 transition-colors font-bold text-sm cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Pestañas: Versiones vs Comparador */}
        <div className="px-6 pt-3 pb-2 bg-white border-b border-slate-200 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPestana('lista')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              pestana === 'lista'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Versiones Guardadas ({perfiles.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setPestana('comparar')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              pestana === 'comparar'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Comparar 2 Versiones</span>
          </button>
        </div>

        {/* Contenido con Scroll */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {pestana === 'comparar' ? (
            <div className="space-y-4 text-xs">
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Versión Base (Antes)
                  </label>
                  <select
                    value={perfilAId}
                    onChange={(e) => setPerfilAId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-semibold"
                  >
                    {perfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre} {p.es_activo ? '(Activa)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-5">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Comparar contra (Después)
                  </label>
                  <select
                    value={perfilBId}
                    onChange={(e) => setPerfilBId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg font-semibold"
                  >
                    <option value={0}>Horario Actual (En pantalla)</option>
                    {perfiles.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre} {p.es_activo ? '(Activa)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-2">
                  <button
                    type="button"
                    onClick={handleComparar}
                    disabled={comparando || perfiles.length === 0}
                    className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {comparando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GitCompare className="w-3.5 h-3.5" />}
                    <span>Comparar</span>
                  </button>
                </div>
              </div>

              {comparacion && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-200">
                      <div className="text-[10px] font-bold uppercase text-slate-500">Total cambios</div>
                      <div className="text-lg font-black text-slate-900">{comparacion.resumen.total_cambios}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                      <div className="text-[10px] font-bold uppercase text-amber-700">Modificados</div>
                      <div className="text-lg font-black text-amber-900">{comparacion.resumen.modificados}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                      <div className="text-[10px] font-bold uppercase text-emerald-700">Agregados</div>
                      <div className="text-lg font-black text-emerald-900">{comparacion.resumen.agregados}</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                      <div className="text-[10px] font-bold uppercase text-rose-700">Eliminados</div>
                      <div className="text-lg font-black text-rose-900">{comparacion.resumen.eliminados}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={filtroDiff}
                        onChange={(e) => setFiltroDiff(e.target.value)}
                        placeholder="Filtrar por curso, día, asignatura o docente..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                      />
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={soloCursosDiff}
                        onChange={(e) => setSoloCursosDiff(e.target.checked)}
                        className="rounded text-indigo-600"
                      />
                      <span>Solo clases de cursos y electivos</span>
                    </label>
                  </div>

                  {diferenciasFiltradas.length === 0 ? (
                    <div className="p-6 text-center bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 font-semibold">
                      No hay diferencias con el filtro actual (ambas versiones coinciden).
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-xl overflow-hidden max-h-[340px] overflow-y-auto">
                      <table className="w-full text-left border-collapse text-[11px]">
                        <thead className="bg-slate-100 text-slate-700 sticky top-0">
                          <tr>
                            <th className="px-3 py-2 font-bold">Curso / Docente</th>
                            <th className="px-3 py-2 font-bold">Día y Bloque</th>
                            <th className="px-3 py-2 font-bold">Antes ({comparacion.perfil_a.nombre.slice(0, 18)})</th>
                            <th className="px-3 py-2 font-bold">Después ({comparacion.perfil_b.nombre.slice(0, 18)})</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {diferenciasFiltradas.map((d, idx) => (
                            <tr key={idx} className="hover:bg-slate-50">
                              <td className="px-3 py-2 font-bold text-slate-800 whitespace-nowrap">
                                <span
                                  className={`inline-block w-2 h-2 rounded-full mr-1.5 ${
                                    d.tipo_cambio === 'AGREGADO'
                                      ? 'bg-emerald-500'
                                      : d.tipo_cambio === 'ELIMINADO'
                                      ? 'bg-rose-500'
                                      : 'bg-amber-500'
                                  }`}
                                />
                                {d.entidad}
                              </td>
                              <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                                {d.dia} · {d.bloque.split('(')[0].trim()}
                              </td>
                              <td className="px-3 py-2 text-rose-800 bg-rose-50/40">{d.antes}</td>
                              <td className="px-3 py-2 text-emerald-900 bg-emerald-50/40 font-semibold">
                                <span className="inline-flex items-center gap-1">
                                  <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                                  {d.despues}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
          {/* Formulario: Guardar Versión Actual */}
          <form
            onSubmit={handleGuardarActual}
            className="p-5 bg-slate-50 rounded-xl border border-slate-200 space-y-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                Guardar Horario Actual como Nueva Versión
              </span>
              <span className="text-xs text-slate-500 font-medium">Congela el estado actual de la grilla</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <input
                  type="text"
                  value={nombreNuevo}
                  onChange={(e) => setNombreNuevo(e.target.value)}
                  placeholder="Ej: Horario Oficial 2026 - Versión A (0 Ventanas)"
                  className="w-full text-sm bg-white border border-slate-300 rounded-lg px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
              <div>
                <button
                  type="submit"
                  disabled={guardando || !nombreNuevo.trim()}
                  className="w-full h-full py-2.5 px-5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg shadow-sm transition-all cursor-pointer flex items-center justify-center"
                >
                  {guardando ? 'Guardando...' : 'Guardar Versión'}
                </button>
              </div>
            </div>

            <div>
              <input
                type="text"
                value={descNueva}
                onChange={(e) => setDescNueva(e.target.value)}
                placeholder="Observaciones opcionales (ej: 'Ajustado con 25 días libres y horas de coordinación martes')"
                className="w-full text-sm bg-white border border-slate-300 rounded-lg px-3.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-600"
              />
            </div>
          </form>

          {/* Listado de Versiones Guardadas */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Versiones Guardadas en el Sistema ({perfiles.length})
              </h3>
              <button
                type="button"
                onClick={cargarPerfiles}
                className="text-xs text-indigo-600 hover:text-indigo-800 font-semibold cursor-pointer"
              >
                Actualizar lista
              </button>
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs text-slate-500">
                <div className="inline-block animate-spin rounded-full h-6 w-6 border-2 border-indigo-600 border-t-transparent mb-2" />
                <p>Cargando versiones registradas...</p>
              </div>
            ) : perfiles.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200 text-slate-500 text-xs">
                <p className="font-semibold text-sm">No hay versiones guardadas aún.</p>
                <p className="text-xs mt-1 text-slate-400">
                  Usa el formulario de arriba para guardar la primera versión de tu horario.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {perfiles.map((p) => {
                  const fechaStr = new Date(p.fecha_creacion).toLocaleDateString('es-CL', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });

                  return (
                    <div
                      key={p.id}
                      className={`p-4 rounded-xl border transition-all ${
                        p.es_activo
                          ? 'border-emerald-300 bg-emerald-50/60 shadow-xs ring-1 ring-emerald-200'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-slate-900">{p.nombre}</span>
                            {p.es_activo && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-700 text-white">
                                ACTIVO EN SISTEMA
                              </span>
                            )}
                          </div>
                          {p.descripcion && (
                            <p className="text-xs text-slate-600 leading-snug">{p.descripcion}</p>
                          )}
                          <div className="text-xs text-slate-500 flex flex-wrap gap-x-4 pt-1">
                            <span>Guardado: <strong>{fechaStr}</strong></span>
                            <span>Bloques: <strong>{p.total_bloques}</strong></span>
                            <span>Ventanas: <strong>{p.total_ventanas} blq</strong></span>
                            <span>Confort: <strong>{p.score_confort}%</strong></span>
                            <span>Normativa: <strong>{p.score_normativa}%</strong></span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {p.es_activo ? (
                            <span className="px-4 py-2 text-xs font-semibold text-emerald-800 bg-emerald-100 rounded-lg border border-emerald-300">
                              En Pantalla
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleActivarPerfil(p)}
                              disabled={activandoId === p.id}
                              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-sm transition-all cursor-pointer"
                            >
                              {activandoId === p.id ? 'Activando...' : 'Cargar y Activar'}
                            </button>
                          )}

                          {!p.es_activo && (
                            <button
                              type="button"
                              onClick={() => handleEliminarPerfil(p)}
                              title="Eliminar esta versión"
                              className="px-3 py-2 text-rose-600 hover:text-rose-800 hover:bg-rose-50 border border-slate-200 rounded-lg transition-colors cursor-pointer text-xs font-medium"
                            >
                              Eliminar
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-500">
          <span>Información: Puedes registrar múltiples versiones para rotaciones trimestrales o semestrales.</span>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold rounded-lg transition-colors cursor-pointer text-sm"
          >
            Cerrar
          </button>
        </div>
      </div>

      <ConfirmModal
        isOpen={Boolean(perfilAEliminar)}
        titulo="Eliminar versión guardada"
        mensaje={`¿Estás seguro de eliminar permanentemente la versión "${perfilAEliminar?.nombre || ''}"? Esta acción no se puede deshacer.`}
        textoConfirmar="Sí, eliminar versión"
        variante="danger"
        onCancel={() => setPerfilAEliminar(null)}
        onConfirm={confirmarEliminacionPerfil}
      />
    </div>
  );
};

export default ModalPerfilesHorario;

