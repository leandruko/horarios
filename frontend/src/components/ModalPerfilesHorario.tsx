'use client';

import React, { useState, useEffect } from 'react';
import toast from 'react-hot-toast';
import { PerfilHorario } from '../types/perfil';
import ConfirmModal from './ConfirmModal';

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

  if (!isOpen) return null;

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

        {/* Contenido con Scroll */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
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

