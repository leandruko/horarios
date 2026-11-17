'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import toast from 'react-hot-toast';
import { HorarioItemDetallado } from '../types/horario';

interface ProfesorBasico {
  id: number;
  nombre: string;
  tipo: string;
  horas_contrato: number;
}

interface ModalClonarReemplazoProps {
  isOpen: boolean;
  onClose: () => void;
  apiBaseUrl?: string;
  profesorPreseleccionadoId?: number | null;
  horarios?: HorarioItemDetallado[];
  onReemplazoCreado: () => void | Promise<void>;
}

export const ModalClonarReemplazo: React.FC<ModalClonarReemplazoProps> = ({
  isOpen,
  onClose,
  apiBaseUrl = '/api-backend',
  profesorPreseleccionadoId = null,
  horarios,
  onReemplazoCreado,
}) => {
  const [profesores, setProfesores] = useState<ProfesorBasico[]>([]);
  const [profesorId, setProfesorId] = useState<number | null>(profesorPreseleccionadoId);
  const [nombreReemplazante, setNombreReemplazante] = useState<string>('');
  const [horasContrato, setHorasContrato] = useState<number>(30);
  const [transferirEnHorario, setTransferirEnHorario] = useState<boolean>(true);
  const [copiarNoLectivos, setCopiarNoLectivos] = useState<boolean>(true);
  // Bloques que el usuario ha desmarcado manualmente (por defecto todos están marcados)
  const [deseleccionados, setDeseleccionados] = useState<Record<number, boolean>>({});
  const [guardando, setGuardando] = useState<boolean>(false);
  const [listaHorarios, setListaHorarios] = useState<HorarioItemDetallado[]>(horarios || []);
  const [cargandoDatos, setCargandoDatos] = useState<boolean>(false);

  // Sincronizar profesor preseleccionado si cambia la prop
  useEffect(() => {
    if (profesorPreseleccionadoId) {
      setProfesorId(profesorPreseleccionadoId);
      setDeseleccionados({});
    }
  }, [profesorPreseleccionadoId]);

  // Sincronizar horarios si fueron pasados como prop
  useEffect(() => {
    if (horarios && horarios.length > 0) {
      setListaHorarios(horarios);
    }
  }, [horarios]);

  // Cargar datos al abrir (una sola vez por apertura)
  const haCargadoRef = useRef<boolean>(false);

  useEffect(() => {
    if (!isOpen) {
      haCargadoRef.current = false;
      return;
    }

    if (haCargadoRef.current) return;
    haCargadoRef.current = true;

    const cargar = async () => {
      try {
        setCargandoDatos(true);
        const pProfs = fetch(`${apiBaseUrl}/profesores`).then((r) => (r.ok ? r.json() : []));
        const pHorarios =
          horarios && horarios.length > 0
            ? Promise.resolve(null)
            : fetch(`${apiBaseUrl}/horarios`).then((r) => (r.ok ? r.json() : null));

        const [dataProfs, dataHorarios] = await Promise.all([pProfs, pHorarios]);

        if (Array.isArray(dataProfs) && dataProfs.length > 0) {
          setProfesores(dataProfs);
          setProfesorId((actual) => {
            if (actual && dataProfs.some((p: ProfesorBasico) => p.id === actual)) {
              return actual;
            }
            if (profesorPreseleccionadoId && dataProfs.some((p: ProfesorBasico) => p.id === profesorPreseleccionadoId)) {
              return profesorPreseleccionadoId;
            }
            return dataProfs[0].id;
          });
        }

        if (dataHorarios?.horarios) {
          setListaHorarios(dataHorarios.horarios);
        }
      } catch (err) {
        console.error('Error al inicializar modal de reemplazo:', err);
      } finally {
        setCargandoDatos(false);
      }
    };

    cargar();
  }, [isOpen, apiBaseUrl, profesorPreseleccionadoId, horarios]);

  // Docente titular seleccionado
  const titular = useMemo(() => {
    return profesores.find((p) => p.id === profesorId) || null;
  }, [profesores, profesorId]);

  // Bloques del docente titular
  const bloquesTitular = useMemo(() => {
    if (!profesorId || !listaHorarios || listaHorarios.length === 0) return [];
    return listaHorarios.filter(
      (h) => h.profesor_regular_id === profesorId || h.profesor_pie_id === profesorId
    );
  }, [profesorId, listaHorarios]);

  // Actualizar sugerencias de nombre y contrato al cambiar el docente titular
  useEffect(() => {
    if (titular) {
      const nombreLimpio = titular.nombre.split('(')[0].trim();
      setNombreReemplazante(`Reemplazo de ${nombreLimpio}`);
      setHorasContrato(titular.horas_contrato || 30);
      setDeseleccionados({});
    }
  }, [titular]);

  // Manejo de checkboxes
  const toggleBloque = (id: number) => {
    setDeseleccionados((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const toggleTodos = (seleccionarTodos: boolean) => {
    if (seleccionarTodos) {
      // Marcar todos = deseleccionados vacío
      setDeseleccionados({});
    } else {
      // Desmarcar todos = todos en deseleccionados
      const todos: Record<number, boolean> = {};
      bloquesTitular.forEach((b) => {
        todos[b.id] = true;
      });
      setDeseleccionados(todos);
    }
  };

  // Bloques seleccionados efectivos
  const bloquesActivos = useMemo(() => {
    return bloquesTitular.filter((b) => !deseleccionados[b.id]);
  }, [bloquesTitular, deseleccionados]);

  const totalSeleccionados = bloquesActivos.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profesorId) {
      toast.error('Selecciona el docente titular con licencia médica.');
      return;
    }
    if (!nombreReemplazante.trim()) {
      toast.error('Ingresa el nombre del docente reemplazante.');
      return;
    }
    if (totalSeleccionados === 0) {
      toast.error('Debes seleccionar al menos un bloque para asignar al reemplazante.');
      return;
    }

    const toastId = toast.loading('Generando perfil y asignando bloques para el reemplazante...');
    try {
      setGuardando(true);
      const idsFinales = bloquesActivos.map((b) => b.id);

      const res = await fetch(`${apiBaseUrl}/profesores/${profesorId}/clonar-reemplazo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre_reemplazante: nombreReemplazante.trim(),
          horas_contrato: Number(horasContrato) || 30,
          transferir_en_horario: transferirEnHorario,
          copiar_no_lectivos: copiarNoLectivos,
          bloques_ids: idsFinales,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.detail || 'Error al generar horario para el reemplazante.');
      }

      const reemplazoCreado = await res.json();
      toast.success(
        `¡Horario de reemplazo creado exitosamente para "${reemplazoCreado.nombre}" con ${idsFinales.length} bloques!`,
        { id: toastId, duration: 5000 }
      );
      if (onReemplazoCreado) await onReemplazoCreado();
      onClose();
    } catch (err: any) {
      toast.error(err.message || 'Error al conectar con el servidor', { id: toastId });
    } finally {
      setGuardando(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-enter">
      <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        {/* Cabecera */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500 text-slate-950 font-black flex items-center justify-center text-sm">
              REP
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight">Gestión de Reemplazos y Licencias Médicas</h2>
              <p className="text-xs text-slate-300">
                Clona y adapta el horario de un docente titular para entregarlo al reemplazante
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white text-lg p-1 transition cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Contenido / Formulario */}
        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5 text-xs text-slate-700">
          {cargandoDatos && (
            <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-center text-xs font-semibold animate-pulse">
              Cargando nómina de docentes y asignaciones horarias...
            </div>
          )}

          {/* Selección de Titular */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Docente Titular con Licencia <span className="text-rose-500">*</span>
              </label>
              <select
                value={profesorId || ''}
                onChange={(e) => {
                  setProfesorId(Number(e.target.value));
                  setDeseleccionados({});
                }}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold focus:ring-2 focus:ring-indigo-500 text-slate-900"
                required
              >
                {profesores.length === 0 && <option value="">Cargando docentes...</option>}
                {profesores.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre} ({p.horas_contrato}h - {p.tipo})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Nombre del Docente Reemplazante <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={nombreReemplazante}
                onChange={(e) => setNombreReemplazante(e.target.value)}
                placeholder="Ej. Rodrigo Morales Tapia (Reemplazo)"
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:ring-2 focus:ring-indigo-500 text-slate-900"
                required
              />
            </div>
          </div>

          {/* Horas de Contrato y Configuración */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
            <div>
              <label className="block font-bold text-slate-800 mb-1">Horas Contrato Reemplazo</label>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={44}
                  value={horasContrato}
                  onChange={(e) => setHorasContrato(Number(e.target.value))}
                  className="w-20 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-bold text-slate-900 text-center"
                />
                <span className="text-slate-500 font-medium">horas/sem</span>
              </div>
            </div>

            <div className="flex flex-col justify-center">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={transferirEnHorario}
                  onChange={(e) => setTransferirEnHorario(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="font-semibold text-slate-800">Asumir en Horario Oficial</span>
              </label>
              <span className="text-[10px] text-slate-500 ml-5">
                Muestra el nombre del reemplazante en los cursos
              </span>
            </div>

            <div className="flex flex-col justify-center">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={copiarNoLectivos}
                  onChange={(e) => setCopiarNoLectivos(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="font-semibold text-slate-800">Incluir Horas No Lectivas</span>
              </label>
              <span className="text-[10px] text-slate-500 ml-5">
                Copia preparación y trabajo pedagógico
              </span>
            </div>
          </div>

          {/* Grilla interactiva de selección de bloques */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <div>
                <span className="font-bold text-slate-900 text-xs block">
                  Bloques a Asignar ({totalSeleccionados} de {bloquesTitular.length} seleccionados)
                </span>
                <span className="text-[11px] text-slate-500">
                  Desmarca los bloques que no correspondan al contrato del reemplazante
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleTodos(true)}
                  className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                >
                  Marcar Todos
                </button>
                <span className="text-slate-300">|</span>
                <button
                  type="button"
                  onClick={() => toggleTodos(false)}
                  className="text-[11px] font-bold text-rose-600 hover:text-rose-800 cursor-pointer"
                >
                  Desmarcar Todos
                </button>
              </div>
            </div>

            {bloquesTitular.length === 0 ? (
              <div className="p-6 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                {cargandoDatos
                  ? 'Cargando bloques del horario...'
                  : 'El docente seleccionado no tiene bloques asignados en el horario actual.'}
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
                {bloquesTitular.map((b) => {
                  const checked = !deseleccionados[b.id];
                  const esClase = b.tipo_actividad === 'CLASE_REGULAR' || b.tipo_actividad === 'CO_DOCENCIA';
                  return (
                    <label
                      key={b.id}
                      className={`flex items-center justify-between px-3.5 py-2 cursor-pointer transition select-none ${
                        checked ? 'bg-indigo-50/40 hover:bg-indigo-50/70' : 'hover:bg-slate-50 opacity-60'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleBloque(b.id)}
                          className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <div>
                          <span className="font-bold text-slate-900 block">{b.titulo}</span>
                          <span className="text-[11px] text-slate-500">
                            {b.dia} • {b.bloque.split('(')[0].trim()}{' '}
                            {b.curso_nombre ? `• ${b.curso_nombre}` : ''}
                          </span>
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          esClase
                            ? 'bg-blue-100 text-blue-800'
                            : b.tipo_actividad === 'LEY_20903'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {b.tipo_actividad.replace('_', ' ')}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* Botones de acción */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
            <span className="text-xs text-slate-500">
              El reemplazante se agregará a la nómina oficial con balance Ley 20.903.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={guardando}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={guardando || totalSeleccionados === 0}
                className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl shadow-sm transition disabled:opacity-50 cursor-pointer"
              >
                {guardando ? 'Generando Reemplazo...' : 'Crear Horario de Reemplazo'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ModalClonarReemplazo;