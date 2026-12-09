'use client';

import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { X, Building2, Plus, Trash2, Loader2, ShieldCheck } from 'lucide-react';

interface SalaCompartida {
  id: number;
  nombre: string;
  capacidad_simultanea: number;
  activa: boolean;
}

interface ModalSalasCompartidasProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
}

export const ModalSalasCompartidas: React.FC<ModalSalasCompartidasProps> = ({
  isOpen,
  onClose,
  apiBaseUrl = '/api-backend',
}) => {
  const [salas, setSalas] = useState<SalaCompartida[]>([]);
  const [cargando, setCargando] = useState<boolean>(false);
  const [nombreNueva, setNombreNueva] = useState<string>('');
  const [capacidadNueva, setCapacidadNueva] = useState<number>(1);
  const [guardando, setGuardando] = useState<boolean>(false);

  const cargarSalas = useCallback(async () => {
    setCargando(true);
    try {
      const res = await fetch(`${apiBaseUrl}/salas`);
      if (res.ok) {
        setSalas(await res.json());
      }
    } catch {
      toast.error('No se pudieron cargar las salas compartidas.');
    } finally {
      setCargando(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    if (isOpen) cargarSalas();
  }, [isOpen, cargarSalas]);

  const handleAgregar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombreNueva.trim()) return;
    setGuardando(true);
    try {
      const res = await fetch(`${apiBaseUrl}/salas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: nombreNueva.trim(),
          capacidad_simultanea: capacidadNueva,
          activa: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'Error al crear sala.');
      toast.success(`Sala '${json.nombre}' agregada.`);
      setNombreNueva('');
      setCapacidadNueva(1);
      await cargarSalas();
    } catch (err: any) {
      toast.error(err.message || 'Error al guardar sala.');
    } finally {
      setGuardando(false);
    }
  };

  const handleActualizar = async (sala: SalaCompartida, patch: Partial<SalaCompartida>) => {
    try {
      const res = await fetch(`${apiBaseUrl}/salas/${sala.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: patch.nombre ?? sala.nombre,
          capacidad_simultanea: patch.capacidad_simultanea ?? sala.capacidad_simultanea,
          activa: patch.activa ?? sala.activa,
        }),
      });
      if (!res.ok) throw new Error('No se pudo actualizar la sala.');
      await cargarSalas();
    } catch (err: any) {
      toast.error(err.message || 'Error al actualizar sala.');
    }
  };

  const handleEliminar = async (sala: SalaCompartida) => {
    try {
      const res = await fetch(`${apiBaseUrl}/salas/${sala.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('No se pudo eliminar.');
      toast.success(`Sala '${sala.nombre}' eliminada.`);
      await cargarSalas();
    } catch (err: any) {
      toast.error(err.message || 'Error al eliminar sala.');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-xl w-full max-h-[85vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Control de Salas y Espacios Compartidos
              </h3>
              <p className="text-[11px] text-slate-500">
                El motor evita asignar más cursos simultáneos que la capacidad de cada espacio
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-200/60 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1 text-xs">
          <form onSubmit={handleAgregar} className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex flex-wrap gap-2 items-end">
            <div className="flex-1 min-w-[180px]">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Nuevo espacio compartido
              </label>
              <input
                type="text"
                value={nombreNueva}
                onChange={(e) => setNombreNueva(e.target.value)}
                placeholder="Ej: Sala de Computación 2, Cancha Sur..."
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                required
              />
            </div>
            <div className="w-28">
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Cursos a la vez
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={capacidadNueva}
                onChange={(e) => setCapacidadNueva(Math.max(1, Number(e.target.value)))}
                className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={guardando || !nombreNueva.trim()}
              className="inline-flex items-center gap-1 px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Agregar</span>
            </button>
          </form>

          {cargando ? (
            <div className="py-8 text-center">
              <Loader2 className="w-5 h-5 text-indigo-600 animate-spin mx-auto" />
            </div>
          ) : (
            <div className="space-y-2">
              {salas.map((s) => (
                <div
                  key={s.id}
                  className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                    s.activa ? 'bg-white border-slate-200' : 'bg-slate-50 border-slate-200 opacity-60'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={s.activa}
                      onChange={(e) => handleActualizar(s, { activa: e.target.checked })}
                      className="rounded text-indigo-600 cursor-pointer"
                      title="Activar/desactivar restricción en el motor"
                    />
                    <span className="font-bold text-slate-800 truncate">{s.nombre}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="text-[11px] text-slate-500 flex items-center gap-1">
                      <span>Máx:</span>
                      <select
                        value={s.capacidad_simultanea}
                        onChange={(e) =>
                          handleActualizar(s, { capacidad_simultanea: Number(e.target.value) })
                        }
                        className="px-2 py-1 border border-slate-300 rounded-md text-xs font-bold bg-white"
                      >
                        {[1, 2, 3, 4].map((n) => (
                          <option key={n} value={n}>
                            {n} curso{n > 1 ? 's' : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleEliminar(s)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                      title="Eliminar espacio"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              Al regenerar el horario, el motor penaliza fuertemente cualquier choque en los espacios activos para que ningún curso quede duplicado en el Gimnasio o Laboratorios.
            </span>
          </div>
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-bold cursor-pointer"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  );
};

export default ModalSalasCompartidas;
