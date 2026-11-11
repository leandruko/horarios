'use client';

import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { PerfilHorario } from '../types/perfil';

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

  // Formulario para guardar versión actual
  const [nombreNuevo, setNombreNuevo] = useState<string>('');
  const [descNueva, setDescNueva] = useState<string>('');

  const cargarPerfiles = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${apiBaseUrl}/perfiles-horario`);
      if (!res.ok) throw new Error('Error al cargar versiones de horarios.');
      const json: PerfilHorario[] = await res.json();
      setPerfiles(json);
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

  const handleEliminarPerfil = async (perfil: PerfilHorario) => {
    if (perfil.es_activo) {
      toast.error('No puedes eliminar el horario activo actualmente.');
      return;
    }

    if (!confirm(`¿Estás seguro de eliminar permanentemente la versión '${perfil.nombre}'?`)) {
      return;
    }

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

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
      <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header Modal */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2.5">
            <span className="p-2 bg-indigo-100 text-indigo-800 rounded-xl text-lg font-bold">🗂️</span>
            <div>
              <h2 className="text-base font-black text-slate-900">
                Gestor de Versiones y Perfiles de Horario
              </h2>
              <p className="text-xs text-slate-500">
                Guarda instantáneas de horarios para rotar versiones, comparar escenarios o restaurar uno anterior.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-200/60 transition-colors font-bold text-sm cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Contenido con Scroll */}
        <div className="p-5 overflow-y-auto space-y-6 flex-1">
          {/* Formulario: Guardar Versión Actual */}
          <form
            onSubmit={handleGuardarActual}
            className="p-4 bg-indigo-50/60 rounded-2xl border border-indigo-200/80 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-indigo-950 uppercase tracking-wider flex items-center gap-1.5">
                <span>💾</span>
                <span>Guardar Horario Actual como Nueva Versión</span>
              </span>
              <span className="text-[10px] text-indigo-600 font-bold">Congela el estado actual de la grilla</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <input
                  type="text"
                  value={nombreNuevo}
                  onChange={(e) => setNombreNuevo(e.target.value)}
                  placeholder="Ej: Horario Oficial 2026 - Versión A (0 Ventanas)"
                  className="w-full text-xs bg-white border border-slate-300 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>
              <div>
                <button
                  type="submit"
                  disabled={guardando || !nombreNuevo.trim()}
                  className="w-full h-full py-2 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <span>{guardando ? 'Guardando...' : '💾 Guardar Versión'}</span>
                </button>
              </div>
            </div>

            <div>
              <input
                type="text"
                value={descNueva}
                onChange={(e) => setDescNueva(e.target.value)}
                placeholder="Observaciones opcionales (ej: 'Ajustado con 25 días libres y horas de coordinación martes')"
                className="w-full text-xs bg-white border border-slate-300 rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-600"
              />
            </div>
          </form>

          {/* Listado de Versiones Guardadas */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                <span>📋</span>
                <span>Versiones Guardadas en el Sistema ({perfiles.length})</span>
              </h3>
              <button
                type="button"
                onClick={cargarPerfiles}
                className="text-[11px] text-slate-500 hover:text-slate-800 font-bold cursor-pointer"
              >
                🔄 Actualizar lista
              </button>
            </div>

            {loading ? (
              <div className="py-12 text-center text-xs text-slate-500">
                <div className="inline-block animate-spin rounded-full h-6 w-6 border-2 border-indigo-600 border-t-transparent mb-2" />
                <p>Cargando versiones registradas...</p>
              </div>
            ) : perfiles.length === 0 ? (
              <div className="p-8 text-center bg-slate-50 rounded-2xl border border-slate-200 text-slate-500 text-xs">
                <p className="font-semibold">No hay versiones guardadas aún.</p>
                <p className="text-[11px] mt-1 text-slate-400">
                  Usa el formulario de arriba para guardar la primera versión de tu horario.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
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
                      className={`p-4 rounded-2xl border transition-all ${
                        p.es_activo
                          ? 'border-emerald-300 bg-emerald-50/50 shadow-2xs ring-1 ring-emerald-200'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-sm text-slate-900">{p.nombre}</span>
                            {p.es_activo && (
                              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-600 text-white shadow-2xs">
                                ★ ACTIVO EN SISTEMA
                              </span>
                            )}
                          </div>
                          {p.descripcion && (
                            <p className="text-xs text-slate-600 leading-snug">{p.descripcion}</p>
                          )}
                          <div className="text-[11px] text-slate-400 flex flex-wrap gap-x-3 pt-0.5">
                            <span>Guardado: <strong>{fechaStr}</strong></span>
                            <span>Bloques: <strong>{p.total_bloques}</strong></span>
                            <span>Ventanas: <strong>{p.total_ventanas} blq</strong></span>
                            <span>Confort: <strong>{p.score_confort}%</strong></span>
                            <span>Normativa: <strong>{p.score_normativa}%</strong></span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {p.es_activo ? (
                            <span className="px-3 py-1.5 text-xs font-bold text-emerald-800 bg-emerald-100 rounded-xl border border-emerald-300">
                              ✓ En Pantalla
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleActivarPerfil(p)}
                              disabled={activandoId === p.id}
                              className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer flex items-center gap-1.5"
                            >
                              <span>⚡</span>
                              <span>{activandoId === p.id ? 'Activando...' : 'Cargar y Activar'}</span>
                            </button>
                          )}

                          {!p.es_activo && (
                            <button
                              type="button"
                              onClick={() => handleEliminarPerfil(p)}
                              title="Eliminar esta versión"
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer text-xs"
                            >
                              🗑️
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
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between text-xs text-slate-500">
          <span>💡 Puedes crear tantas versiones como necesites para rotaciones trimestrales o semestrales.</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors cursor-pointer"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};

export default ModalPerfilesHorario;

