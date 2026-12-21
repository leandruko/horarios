'use client';

import React, { useState, useMemo, useEffect } from 'react';
import toast from 'react-hot-toast';
import {
  FileSpreadsheet,
  Printer,
  RefreshCw,
  Wrench,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  School,
  User,
  LayoutGrid,
  SlidersHorizontal,
  Search,
  Users,
  CalendarRange,
  Save,
  Rocket,
  Clock,
  GripVertical,
  CheckCircle2,
  Sparkles,
  CalendarDays,
  Trash2,
  Lock,
  Unlock,
  Undo2,
  Redo2,
  ShieldCheck,
  Building2,
  UserCheck,
  AlertTriangle,
  FileDown,
} from 'lucide-react';
import {
  HorarioItemDetallado,
  GenerarHorarioResponse,
  Profesor,
  formatearMinutos,
} from '../types/horario';
import ModalPerfilesHorario from './ModalPerfilesHorario';
import { ModalClonarReemplazo } from './ModalClonarReemplazo';
import ConfirmModal from './ConfirmModal';
import ModalPrechequeo from './ModalPrechequeo';
import ModalProfesoresLibres from './ModalProfesoresLibres';
import ModalSalasCompartidas from './ModalSalasCompartidas';

type AccionHistorial =
  | {
      tipo: 'MOVER';
      horarioId: number;
      desdeDia: string;
      desdeBloque: string;
      haciaDia: string;
      haciaBloque: string;
      etiqueta: string;
    }
  | {
      tipo: 'INTERCAMBIAR';
      id1: number;
      id2: number;
      etiqueta: string;
    }
  | {
      tipo: 'FIJAR';
      horarioId: number;
      valorAnterior: boolean;
      valorNuevo: boolean;
      etiqueta: string;
    };

interface HorarioGridProps {
  data: GenerarHorarioResponse | null;
  isLoading?: boolean;
  onGenerarHorario?: () => void;
  onGenerarHorarioProfundo?: () => void;
  onSeedDemo?: () => void;
  apiBaseUrl?: string;
  onVerAuditoriaVentanas?: () => void;
  onVerRecomendaciones?: () => void;
  onNavegarSeccion?: (seccion: string) => void;
  onRecargar?: () => void | Promise<void>;
  onActualizarHorariosLocal?: (
    updater: (horarios: HorarioItemDetallado[]) => HorarioItemDetallado[]
  ) => void;
}

const DIAS_SEMANA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];

const BLOQUES_DIURNOS = [
  'Bloque 1 (08:00 - 08:45)',
  'Bloque 2 (08:45 - 09:30)',
  'Bloque 3 (09:50 - 10:35)',
  'Bloque 4 (10:35 - 11:20)',
  'Bloque 5 (11:40 - 12:25)',
  'Bloque 6 (12:25 - 13:10)',
  'Bloque 7 (13:55 - 14:40)',
  'Bloque 8 (14:40 - 15:25)',
  'Bloque 9 (15:25 - 16:10)',
  'Bloque 10 Tarde (16:10 - 16:55)',
];

export const BLOQUE_CONSEJO_PROFESORES = 'Consejo de Profesores (16:30 - 18:30)';
export const BLOQUE_CONSEJO_PARVULARIA = 'Consejo Técnico Parvularia (15:55 - 17:00)';

const BLOQUES_EPJA = [
  'Bloque 11 EPJA (17:00 - 18:30)',
  'Bloque 12 EPJA (18:40 - 20:10)',
  'Bloque 13 EPJA (20:20 - 21:50)',
];

const BLOQUES_ORDENADOS = [
  ...BLOQUES_DIURNOS,
  BLOQUE_CONSEJO_PARVULARIA,
  BLOQUE_CONSEJO_PROFESORES,
  ...BLOQUES_EPJA,
];

export const HorarioGrid: React.FC<HorarioGridProps> = ({
  data,
  isLoading = false,
  onGenerarHorario,
  onGenerarHorarioProfundo,
  onSeedDemo,
  apiBaseUrl = '/api-backend',
  onVerAuditoriaVentanas,
  onVerRecomendaciones,
  onNavegarSeccion,
  onRecargar,
  onActualizarHorariosLocal,
}) => {
  // Modo de visualización enfocado (evita mostrar los 16 cursos apilados al entrar)
  const [modoVista, setModoVista] = useState<'curso' | 'docente' | 'sala' | 'general'>('curso');
  const [salaFiltro, setSalaFiltro] = useState<string>('todos');
  const [mostrarModalProfesoresLibres, setMostrarModalProfesoresLibres] = useState<boolean>(false);
  const [mostrarModalSalas, setMostrarModalSalas] = useState<boolean>(false);
  const [busquedaDocente, setBusquedaDocente] = useState<string>('');
  const [menuRegenerar, setMenuRegenerar] = useState<boolean>(false);
  const [menuHerramientas, setMenuHerramientas] = useState<boolean>(false);
  const [menuPdf, setMenuPdf] = useState<boolean>(false);
  const [descargandoPdf, setDescargandoPdf] = useState<boolean>(false);

  const handleDescargarPdf = async (modo: 'cursos' | 'docentes', entidadId?: number) => {
    setMenuPdf(false);
    const toastId = toast.loading('Generando PDF listo para imprimir...');
    setDescargandoPdf(true);
    try {
      const qs = new URLSearchParams({ modo, t: String(Date.now()) });
      if (entidadId) qs.set('entidad_id', String(entidadId));
      const res = await fetch(`${apiBaseUrl}/exportar-pdf?${qs.toString()}`, { cache: 'no-store' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (res.status === 404) {
          throw new Error(
            'El ejecutable Horarios_ALafken.exe de este PC es una versión anterior y aún no incluye el generador PDF. Actualiza la carpeta del portable con el nuevo Horarios_ALafken_Portable.zip (conservando tu horarios.db).'
          );
        }
        throw new Error(err.detail || 'No se pudo generar el PDF.');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
      a.download = `Horarios_ALafken_${modo}${entidadId ? `_${entidadId}` : ''}_${stamp}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success('PDF descargado (A4 horizontal listo para imprimir).', { id: toastId });
    } catch (err: any) {
      toast.error(err.message || 'Error al generar PDF.', { id: toastId });
    } finally {
      setDescargandoPdf(false);
    }
  };
  const [mostrarFiltrosExtra, setMostrarFiltrosExtra] = useState<boolean>(false);
  const [mostrarModalPrechequeo, setMostrarModalPrechequeo] = useState<boolean>(false);
  const [confirmDesfijarTodos, setConfirmDesfijarTodos] = useState<boolean>(false);

  // Pila de Deshacer / Rehacer (Ctrl+Z / Ctrl+Y) para movimientos, intercambios y candados
  const [undoStack, setUndoStack] = useState<AccionHistorial[]>([]);
  const [redoStack, setRedoStack] = useState<AccionHistorial[]>([]);
  const [ejecutandoUndoRedo, setEjecutandoUndoRedo] = useState<boolean>(false);

  const totalBloquesFijos = useMemo(() => {
    if (!data?.horarios) return 0;
    const vistosElectivo = new Set<string>();
    let count = 0;
    for (const h of data.horarios) {
      if (!h.bloque_fijo) continue;
      if (h.tipo_actividad === 'ELECTIVO' && h.banda_electiva_id) {
        const key = `${h.banda_electiva_id}|${h.dia}|${h.bloque}`;
        if (vistosElectivo.has(key)) continue;
        vistosElectivo.add(key);
      }
      count += 1;
    }
    return count;
  }, [data?.horarios]);

  const registrarAccionHistorial = (accion: AccionHistorial) => {
    setUndoStack((prev) => [...prev.slice(-29), accion]);
    setRedoStack([]);
  };

  const ejecutarAccionHistorial = async (accion: AccionHistorial, direccion: 'undo' | 'redo') => {
    const label = direccion === 'undo' ? `Deshaciendo: ${accion.etiqueta}` : `Rehaciendo: ${accion.etiqueta}`;
    const toastId = toast.loading(label);
    setEjecutandoUndoRedo(true);
    try {
      if (accion.tipo === 'MOVER') {
        const diaObjetivo = direccion === 'undo' ? accion.desdeDia : accion.haciaDia;
        const bloqueObjetivo = direccion === 'undo' ? accion.desdeBloque : accion.haciaBloque;
        const res = await fetch(`${apiBaseUrl}/horarios/mover-bloque`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            horario_id: accion.horarioId,
            nuevo_dia: diaObjetivo,
            nuevo_bloque: bloqueObjetivo,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.detail || 'No se pudo revertir el movimiento.');
      } else if (accion.tipo === 'INTERCAMBIAR') {
        const res = await fetch(`${apiBaseUrl}/horarios/intercambiar-bloques`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            horario_id_1: accion.id1,
            horario_id_2: accion.id2,
          }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.detail || 'No se pudo revertir el intercambio.');
      } else if (accion.tipo === 'FIJAR') {
        const valorObjetivo = direccion === 'undo' ? accion.valorAnterior : accion.valorNuevo;
        const res = await fetch(`${apiBaseUrl}/horarios/${accion.horarioId}/fijar`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bloque_fijo: valorObjetivo }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.detail || 'No se pudo cambiar el candado.');
      }
      toast.success(
        direccion === 'undo' ? `Deshecho: ${accion.etiqueta}` : `Rehecho: ${accion.etiqueta}`,
        { id: toastId }
      );
      if (onRecargar) await onRecargar();
      return true;
    } catch (err: any) {
      toast.error(err.message || 'No se pudo completar la acción.', { id: toastId });
      return false;
    } finally {
      setEjecutandoUndoRedo(false);
    }
  };

  const handleDeshacer = async () => {
    if (ejecutandoUndoRedo || undoStack.length === 0) return;
    const ultima = undoStack[undoStack.length - 1];
    const ok = await ejecutarAccionHistorial(ultima, 'undo');
    if (ok) {
      setUndoStack((prev) => prev.slice(0, -1));
      setRedoStack((prev) => [...prev.slice(-29), ultima]);
    }
  };

  const handleRehacer = async () => {
    if (ejecutandoUndoRedo || redoStack.length === 0) return;
    const siguiente = redoStack[redoStack.length - 1];
    const ok = await ejecutarAccionHistorial(siguiente, 'redo');
    if (ok) {
      setRedoStack((prev) => prev.slice(0, -1));
      setUndoStack((prev) => [...prev.slice(-29), siguiente]);
    }
  };

  // Atajos de teclado Ctrl+Z y Ctrl+Y / Ctrl+Shift+Z en la grilla
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        if (undoStack.length > 0 && !ejecutandoUndoRedo) {
          e.preventDefault();
          handleDeshacer();
        }
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        if (redoStack.length > 0 && !ejecutandoUndoRedo) {
          e.preventDefault();
          handleRehacer();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const handleToggleFijarBloque = async (item: HorarioItemDetallado, e: React.MouseEvent) => {
    e.stopPropagation();
    if (ejecutandoMovimiento || ejecutandoUndoRedo) return;
    const valorAnterior = Boolean(item.bloque_fijo);
    const valorNuevo = !valorAnterior;
    const aplicarEstadoLocal = (nuevoVal: boolean) => {
      if (!onActualizarHorariosLocal) return;
      onActualizarHorariosLocal((prev) =>
        prev.map((h) => {
          if (h.id === item.id) return { ...h, bloque_fijo: nuevoVal };
          if (
            item.tipo_actividad === 'ELECTIVO' &&
            item.banda_electiva_id &&
            h.banda_electiva_id === item.banda_electiva_id &&
            h.dia === item.dia &&
            h.bloque === item.bloque
          ) {
            return { ...h, bloque_fijo: nuevoVal };
          }
          return h;
        })
      );
    };
    aplicarEstadoLocal(valorNuevo);
    try {
      setEjecutandoMovimiento(true);
      const res = await fetch(`${apiBaseUrl}/horarios/${item.id}/fijar`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bloque_fijo: valorNuevo }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'No se pudo actualizar el candado.');
      registrarAccionHistorial({
        tipo: 'FIJAR',
        horarioId: item.id,
        valorAnterior,
        valorNuevo,
        etiqueta: `${valorNuevo ? 'Fijar' : 'Desfijar'} ${item.asignatura || item.titulo}`,
      });
      toast.success(json.message || (valorNuevo ? 'Bloque fijado con candado.' : 'Candado quitado.'), {
        duration: 2200,
      });
    } catch (err: any) {
      aplicarEstadoLocal(valorAnterior);
      toast.error(err.message || 'Error al cambiar candado.');
    } finally {
      setEjecutandoMovimiento(false);
    }
  };

  const handleDesfijarTodos = async () => {
    const toastId = toast.loading('Quitando todos los candados...');
    try {
      setEjecutandoMovimiento(true);
      const res = await fetch(`${apiBaseUrl}/horarios/desfijar-todos`, { method: 'POST' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'No se pudieron quitar los candados.');
      toast.success(json.message || 'Candados eliminados.', { id: toastId });
      if (onRecargar) await onRecargar();
    } catch (err: any) {
      toast.error(err.message || 'Error al quitar candados.', { id: toastId });
    } finally {
      setEjecutandoMovimiento(false);
    }
  };

  const handleGenerarConPrechequeo = async (modo: 'profundo' | 'rapido') => {
    try {
      const res = await fetch(`${apiBaseUrl}/horarios/prechequeo`);
      if (res.ok) {
        const diag = await res.json();
        if (diag && diag.factible_preliminar === false) {
          toast.error(
            `Se detectaron ${diag.total_errores || 1} problema(s) antes de generar. Revisa el pre-chequeo.`
          );
          setMostrarModalPrechequeo(true);
          return;
        }
      }
    } catch {
      // Si falla la consulta de prechequeo, dejamos continuar la generación normal
    }
    if (modo === 'profundo') {
      (onGenerarHorarioProfundo || onGenerarHorario)?.();
    } else {
      onGenerarHorario?.();
    }
  };

  // Drag & Drop interactivo con validación en tiempo real
  const [draggedItem, setDraggedItem] = useState<HorarioItemDetallado | null>(null);
  const [dragOverCelda, setDragOverCelda] = useState<{ dia: string; bloque: string } | null>(null);
  const [confirmEliminarBloque, setConfirmEliminarBloque] = useState<HorarioItemDetallado | null>(null);

  // Filtros
  const [nivelFiltro, setNivelFiltro] = useState<string>('todos');
  const [cursoFiltro, setCursoFiltro] = useState<string>('todos');
  const [profesorFiltro, setProfesorFiltro] = useState<string>('todos');
  const [tipoActividadFiltro, setTipoActividadFiltro] = useState<string>('todos');
  const [diaFiltro, setDiaFiltro] = useState<string>('todos');
  const [jornadaFiltro, setJornadaFiltro] = useState<'todas' | 'manana' | 'tarde' | 'epja'>('todas');

  // Estado del Modal de Impresión Selectiva
  const [mostrarModalImpresion, setMostrarModalImpresion] = useState<boolean>(false);
  const [mostrarModalPerfiles, setMostrarModalPerfiles] = useState<boolean>(false);
  const [modoImpresion, setModoImpresion] = useState<'curso' | 'profesor'>('curso');
  const [busquedaImpresion, setBusquedaImpresion] = useState<string>('');
  const [cursosSeleccionadosImp, setCursosSeleccionadosImp] = useState<number[]>([]);
  const [profesoresSeleccionadosImp, setProfesoresSeleccionadosImp] = useState<number[]>([]);
  const [incluirDesgloseProf, setIncluirDesgloseProf] = useState<boolean>(true);
  const [profesoresCompletos, setProfesoresCompletos] = useState<Profesor[]>([]);
  const [descargandoExcel, setDescargandoExcel] = useState<boolean>(false);

  // Estados para Reemplazos y Licencias Médicas
  const [mostrarModalReemplazo, setMostrarModalReemplazo] = useState<boolean>(false);
  const [profesorReemplazoId, setProfesorReemplazoId] = useState<number | null>(null);

  // Estados para Asignación Manual de Bloques
  const [modalAsignar, setModalAsignar] = useState<{
    isOpen: boolean;
    dia: string;
    bloque: string;
  }>({
    isOpen: false,
    dia: 'Lunes',
    bloque: '',
  });

  const [formAsignar, setFormAsignar] = useState<{
    profesor_id: number;
    curso_id: number | null;
    tipo_actividad: string;
    titulo: string;
    sala: string;
  }>({
    profesor_id: 0,
    curso_id: null,
    tipo_actividad: 'TRABAJO_PEDAGOGICO',
    titulo: 'Trabajo Pedagógico',
    sala: 'Sala de Profesores',
  });

  const [guardandoBloqueManual, setGuardandoBloqueManual] = useState<boolean>(false);

  // Estados para Mover / Intercambiar Bloques de Horario
  const [modalMover, setModalMover] = useState<{
    isOpen: boolean;
    item: HorarioItemDetallado | null;
    nuevoDia: string;
    nuevoBloque: string;
  }>({
    isOpen: false,
    item: null,
    nuevoDia: 'Lunes',
    nuevoBloque: '',
  });
  const [ejecutandoMovimiento, setEjecutandoMovimiento] = useState<boolean>(false);

  // Estados para Gestionar / Deshacer / Reacomodar o Eliminar Bloques
  const [modalGestionarQuitar, setModalGestionarQuitar] = useState<{
    isOpen: boolean;
    item: HorarioItemDetallado | null;
  }>({
    isOpen: false,
    item: null,
  });
  const [ejecutandoAccionBloque, setEjecutandoAccionBloque] = useState<boolean>(false);

  const handleAbrirModalAsignar = (dia: string, bloque: string) => {
    // Buscar docentes ocupados en este bloque para priorizar un docente libre
    const ocupadosEnSlot = new Set<number>();
    if (data?.horarios) {
      for (const h of data.horarios) {
        if (h.dia === dia && h.bloque === bloque) {
          if (h.profesor_regular_id) ocupadosEnSlot.add(h.profesor_regular_id);
          if (h.profesor_pie_id) ocupadosEnSlot.add(h.profesor_pie_id);
        }
      }
    }

    const candidatos = profesoresCompletos.length > 0 ? profesoresCompletos : profesoresDisponibles;
    let profIdDefecto = 0;
    if (profesorFiltro !== 'todos') {
      profIdDefecto = Number(profesorFiltro);
    } else {
      const primerLibre = candidatos.find((p) => !ocupadosEnSlot.has(p.id));
      profIdDefecto = primerLibre ? primerLibre.id : (candidatos[0]?.id || 0);
    }

    const cursoIdDefecto =
      cursoFiltro !== 'todos' && cursoFiltro !== 'no_lectivas'
        ? Number(cursoFiltro)
        : null;

    setModalAsignar({
      isOpen: true,
      dia,
      bloque,
    });

    setFormAsignar({
      profesor_id: profIdDefecto,
      curso_id: cursoIdDefecto,
      tipo_actividad: 'TRABAJO_PEDAGOGICO',
      titulo: 'Trabajo Pedagógico',
      sala: cursoIdDefecto
        ? (cursosDisponibles.find((c) => c.id === cursoIdDefecto)?.nombre || 'Sala de Clases')
        : 'Sala de Profesores',
    });
  };

  const handleGuardarBloqueManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formAsignar.profesor_id) {
      toast.error('Selecciona un docente para asignar el bloque.');
      return;
    }

    // Validación preventiva en cliente contra topes de horario
    const topeDocente = docentesOcupadosEnBloque.get(formAsignar.profesor_id);
    if (topeDocente) {
      toast.error(`Tope detectado: El docente ya tiene una clase en este bloque (${topeDocente}). No se puede duplicar.`);
      return;
    }

    if (formAsignar.curso_id) {
      const topeCurso = cursosOcupadosEnBloque.get(formAsignar.curso_id);
      if (topeCurso) {
        toast.error(`Tope detectado: El curso ya tiene asignada la clase (${topeCurso}) en este bloque.`);
        return;
      }
    }

    const toastId = toast.loading('Guardando bloque en la grilla...');
    try {
      setGuardandoBloqueManual(true);
      const res = await fetch(`${apiBaseUrl}/horarios/asignar-bloque`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dia: modalAsignar.dia,
          bloque: modalAsignar.bloque,
          profesor_id: formAsignar.profesor_id,
          curso_id: formAsignar.curso_id || null,
          tipo_actividad: formAsignar.tipo_actividad,
          titulo: formAsignar.titulo.trim() || 'Actividad Asignada',
          sala: formAsignar.sala.trim() || 'Sala de Profesores',
        }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al asignar el bloque manual.');
      }

      toast.success('¡Bloque asignado exitosamente al horario!', { id: toastId });
      setModalAsignar({ isOpen: false, dia: 'Lunes', bloque: '' });
      if (onRecargar) await onRecargar();
    } catch (err: any) {
      toast.error(err.message || 'Error de conexión', { id: toastId });
    } finally {
      setGuardandoBloqueManual(false);
    }
  };

  const handleAbrirGestionarQuitar = (item: HorarioItemDetallado, e: React.MouseEvent) => {
    e.stopPropagation();
    setModalGestionarQuitar({
      isOpen: true,
      item,
    });
  };

  const handleRevertirBloque = async (item: HorarioItemDetallado, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const posStr = item.posicion_anterior_dia
      ? `${item.posicion_anterior_dia} ${item.posicion_anterior_bloque ? item.posicion_anterior_bloque.split('(')[0].trim() : ''}`
      : 'su posición previa';
    const toastId = toast.loading(`Restaurando bloque a ${posStr}...`);
    try {
      setEjecutandoAccionBloque(true);
      const res = await fetch(`${apiBaseUrl}/horarios/revertir-bloque`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ horario_id: item.id }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al revertir el bloque.');
      }
      const dataRes = await res.json();
      toast.success(dataRes.message || 'Bloque restaurado a su posición previa', { id: toastId, duration: 4500 });
      setModalGestionarQuitar({ isOpen: false, item: null });
      if (onRecargar) await onRecargar();
    } catch (err: any) {
      toast.error(err.message || 'Error al revertir bloque', { id: toastId });
    } finally {
      setEjecutandoAccionBloque(false);
    }
  };

  const handleReacomodarBloque = async (item: HorarioItemDetallado, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const toastId = toast.loading('Buscando un espacio libre disponible para reacomodar...');
    try {
      setEjecutandoAccionBloque(true);
      const res = await fetch(`${apiBaseUrl}/horarios/reacomodar-bloque`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ horario_id: item.id }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al reacomodar bloque.');
      }
      const dataRes = await res.json();
      toast.success(dataRes.message || 'Bloque reubicado en un espacio disponible', { id: toastId, duration: 5000 });
      setModalGestionarQuitar({ isOpen: false, item: null });
      if (onRecargar) await onRecargar();
    } catch (err: any) {
      toast.error(err.message || 'Error al reacomodar bloque', { id: toastId });
    } finally {
      setEjecutandoAccionBloque(false);
    }
  };

  const handleEliminarDefinitivo = async (item: HorarioItemDetallado) => {
    const toastId = toast.loading('Eliminando bloque definitivamente del horario...');
    try {
      setEjecutandoAccionBloque(true);
      const res = await fetch(`${apiBaseUrl}/horarios/${item.id}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al eliminar el bloque.');
      }
      toast.success('Bloque eliminado del horario', { id: toastId });
      setModalGestionarQuitar({ isOpen: false, item: null });
      if (onRecargar) await onRecargar();
    } catch (err: any) {
      toast.error(err.message || 'Error al eliminar bloque', { id: toastId });
    } finally {
      setEjecutandoAccionBloque(false);
    }
  };

  const handleAbrirModalMover = (item: HorarioItemDetallado) => {
    setModalMover({
      isOpen: true,
      item,
      nuevoDia: item.dia,
      nuevoBloque: item.bloque,
    });
  };

  const handleEjecutarMoverBloque = async () => {
    if (!modalMover.item) return;
    const toastId = toast.loading('Reubicando bloque en el horario...');
    try {
      setEjecutandoMovimiento(true);
      const res = await fetch(`${apiBaseUrl}/horarios/mover-bloque`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          horario_id: modalMover.item.id,
          nuevo_dia: modalMover.nuevoDia,
          nuevo_bloque: modalMover.nuevoBloque,
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al reubicar bloque.');
      }
      const dataRes = await res.json();
      registrarAccionHistorial({
        tipo: 'MOVER',
        horarioId: modalMover.item.id,
        desdeDia: modalMover.item.dia,
        desdeBloque: modalMover.item.bloque,
        haciaDia: modalMover.nuevoDia,
        haciaBloque: modalMover.nuevoBloque,
        etiqueta: `Mover ${modalMover.item.asignatura || modalMover.item.titulo}`,
      });
      toast.success(dataRes.message || 'Bloque reubicado exitosamente', { id: toastId, duration: 4500 });
      setModalMover({ isOpen: false, item: null, nuevoDia: 'Lunes', nuevoBloque: '' });
      if (onRecargar) await onRecargar();
    } catch (err: any) {
      toast.error(err.message || 'Error al mover bloque', { id: toastId });
    } finally {
      setEjecutandoMovimiento(false);
    }
  };

  const handleEjecutarIntercambio = async (itemDestinoId: number) => {
    if (!modalMover.item) return;
    const toastId = toast.loading('Intercambiando bloques en el horario...');
    try {
      setEjecutandoMovimiento(true);
      const res = await fetch(`${apiBaseUrl}/horarios/intercambiar-bloques`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          horario_id_1: modalMover.item.id,
          horario_id_2: itemDestinoId,
        }),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al intercambiar bloques.');
      }
      const dataRes = await res.json();
      registrarAccionHistorial({
        tipo: 'INTERCAMBIAR',
        id1: modalMover.item.id,
        id2: itemDestinoId,
        etiqueta: `Intercambiar ${modalMover.item.asignatura || modalMover.item.titulo}`,
      });
      toast.success(dataRes.message || 'Bloques intercambiados correctamente', { id: toastId, duration: 4500 });
      setModalMover({ isOpen: false, item: null, nuevoDia: 'Lunes', nuevoBloque: '' });
      if (onRecargar) await onRecargar();
    } catch (err: any) {
      toast.error(err.message || 'Error al intercambiar bloques', { id: toastId });
    } finally {
      setEjecutandoMovimiento(false);
    }
  };

  const handleConsolidarDiasLibres = async () => {
    const toastId = toast.loading('Consolidando horas no lectivas para liberar días a los docentes...');
    try {
      const res = await fetch(`${apiBaseUrl}/solver/consolidar-dias-libres-todos`, {
        method: 'POST',
      });
      if (!res.ok) throw new Error('Error al consolidar días libres.');
      const jsonRes = await res.json();
      toast.success(jsonRes.message || 'Días libres consolidados exitosamente', { id: toastId, duration: 5500 });
      if (onRecargar) await onRecargar();
    } catch (err: any) {
      toast.error(err.message || 'Error al consolidar', { id: toastId });
    }
  };

  const handleDescargarExcel = async () => {
    const toastId = toast.loading('Generando libro Excel institucional actualizado...');
    try {
      setDescargandoExcel(true);
      const res = await fetch(`${apiBaseUrl}/exportar-excel?t=${Date.now()}`, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) {
        throw new Error('Error al generar el archivo Excel');
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const ahora = new Date();
      const fechaStr = `${ahora.getFullYear()}${String(ahora.getMonth() + 1).padStart(2, '0')}${String(ahora.getDate()).padStart(2, '0')}_${String(ahora.getHours()).padStart(2, '0')}${String(ahora.getMinutes()).padStart(2, '0')}`;
      a.download = `Horarios_Oficiales_Colegio_A_Lafken_${fechaStr}.xlsx`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      toast.success('¡Excel oficial actualizado descargado!', { id: toastId, duration: 4000 });
    } catch (err: any) {
      toast.error(err.message || 'Error al descargar el archivo Excel', { id: toastId });
    } finally {
      setDescargandoExcel(false);
    }
  };

  // Cargar datos completos de profesores (para el cuadro DESGLOSE CARGA HORARIA al imprimir)
  useEffect(() => {
    fetch(`${apiBaseUrl}/profesores`)
      .then((r) => (r.ok ? r.json() : []))
      .then((profs) => {
        if (Array.isArray(profs)) setProfesoresCompletos(profs);
      })
      .catch(() => { });
  }, [apiBaseUrl, data]);

  // Días visibles según filtros de navegación rápida
  const diasVisibles = useMemo(() => {
    if (diaFiltro === 'todos') return DIAS_SEMANA;
    return [diaFiltro];
  }, [diaFiltro]);

  // Listas de Cursos y Docentes disponibles
  const { cursosDisponibles, profesoresDisponibles } = useMemo(() => {
    if (!data?.horarios) return { cursosDisponibles: [], profesoresDisponibles: [] };

    const cursosMap = new Map<number, { id: number; nombre: string; nivel: string }>();
    const profsMap = new Map<number, { id: number; nombre: string; esPie: boolean }>();

    data.horarios.forEach((item) => {
      if (item.curso_id && item.curso_nombre && !item.curso_nombre.includes('Sin curso')) {
        cursosMap.set(item.curso_id, {
          id: item.curso_id,
          nombre: item.curso_nombre,
          nivel: (item.curso_nivel as string) || 'General',
        });
      }

      if (item.profesor_regular_id && item.profesor_regular_nombre) {
        profsMap.set(item.profesor_regular_id, {
          id: item.profesor_regular_id,
          nombre: item.profesor_regular_nombre,
          esPie: false,
        });
      }

      if (item.profesor_pie_id && item.profesor_pie_nombre) {
        profsMap.set(item.profesor_pie_id, {
          id: item.profesor_pie_id,
          nombre: item.profesor_pie_nombre,
          esPie: true,
        });
      }
    });

    const ordenEscolar = (nombre: string): number => {
      const n = nombre.toLowerCase();
      if (n.includes('nt1') || n.includes('pre-k') || n.includes('prek')) return 1;
      if (n.includes('nt2') || n.includes('kínder') || n.includes('kinder')) return 2;
      if (n.includes('epja')) {
        const m = n.match(/\d+/);
        return 300 + (m ? Number(m[0]) : 9);
      }
      const m = n.match(/\d+/);
      const num = m ? Number(m[0]) : 50;
      if (n.includes('básic') || n.includes('basic')) return 10 + num;
      if (n.includes('medio')) return 100 + num;
      return 200 + num;
    };

    return {
      cursosDisponibles: Array.from(cursosMap.values()).sort(
        (a, b) => ordenEscolar(a.nombre) - ordenEscolar(b.nombre)
      ),
      profesoresDisponibles: Array.from(profsMap.values()).sort((a, b) =>
        a.nombre.localeCompare(b.nombre, 'es')
      ),
    };
  }, [data]);

  // Pre-seleccionar automáticamente un curso al abrir en modo "Por Curso" (evita sábana gigante ilegible)
  useEffect(() => {
    if (modoVista === 'curso' && cursosDisponibles.length > 0) {
      const existe = cursosDisponibles.some((c) => c.id.toString() === cursoFiltro);
      if (!existe) {
        const primeroBasica = cursosDisponibles.find((c) => c.nombre.startsWith('1°'));
        const elegido = primeroBasica || cursosDisponibles[0];
        setCursoFiltro(elegido.id.toString());
      }
      if (profesorFiltro !== 'todos') setProfesorFiltro('todos');
      if (nivelFiltro !== 'todos') setNivelFiltro('todos');
    } else if (modoVista === 'docente' && profesoresDisponibles.length > 0) {
      const existe = profesoresDisponibles.some((p) => p.id.toString() === profesorFiltro);
      if (!existe) {
        setProfesorFiltro(profesoresDisponibles[0].id.toString());
      }
      if (cursoFiltro !== 'todos') setCursoFiltro('todos');
      if (nivelFiltro !== 'todos') setNivelFiltro('todos');
    }
  }, [modoVista, cursosDisponibles, profesoresDisponibles, cursoFiltro, profesorFiltro, nivelFiltro]);

  // Lista de salas disponibles con conteo de usos y detección de choques simultáneos
  const salasDisponibles = useMemo(() => {
    if (!data?.horarios) return [] as { nombre: string; usos: number; choques: number; esEspecial: boolean }[];
    const usosPorSala = new Map<string, number>();
    const slotsPorSala = new Map<string, Map<string, number>>();
    for (const h of data.horarios) {
      const s = (h.sala || '').trim();
      if (!s) continue;
      usosPorSala.set(s, (usosPorSala.get(s) || 0) + 1);
      if (!slotsPorSala.has(s)) slotsPorSala.set(s, new Map());
      const slotKey = `${h.dia}|${h.bloque}`;
      const sm = slotsPorSala.get(s)!;
      sm.set(slotKey, (sm.get(slotKey) || 0) + 1);
    }
    const especialesKeywords = ['gimnasio', 'cancha', 'laboratorio', 'enlaces', 'música', 'musica', 'artes', 'biblioteca', 'cra', 'recurso'];
    const arr = Array.from(usosPorSala.entries()).map(([nombre, usos]) => {
      const sm = slotsPorSala.get(nombre)!;
      let choques = 0;
      sm.forEach((cnt) => {
        if (cnt > 1) choques += 1;
      });
      const low = nombre.toLowerCase();
      const esEspecial = especialesKeywords.some((k) => low.includes(k));
      return { nombre, usos, choques, esEspecial };
    });
    arr.sort((a, b) => {
      if (a.esEspecial !== b.esEspecial) return a.esEspecial ? -1 : 1;
      return a.nombre.localeCompare(b.nombre, 'es');
    });
    return arr;
  }, [data?.horarios]);

  const cambiarModoVista = (nuevoModo: 'curso' | 'docente' | 'sala' | 'general') => {
    setModoVista(nuevoModo);
    setMenuRegenerar(false);
    setMenuHerramientas(false);
    if (nuevoModo === 'curso') {
      setProfesorFiltro('todos');
      setSalaFiltro('todos');
      setNivelFiltro('todos');
      setTipoActividadFiltro('todos');
      if (cursosDisponibles.length > 0 && !cursosDisponibles.some((c) => c.id.toString() === cursoFiltro)) {
        const primeroBasica = cursosDisponibles.find((c) => c.nombre.startsWith('1°'));
        setCursoFiltro((primeroBasica || cursosDisponibles[0]).id.toString());
      }
    } else if (nuevoModo === 'docente') {
      setCursoFiltro('todos');
      setSalaFiltro('todos');
      setNivelFiltro('todos');
      setTipoActividadFiltro('todos');
      if (profesoresDisponibles.length > 0 && !profesoresDisponibles.some((p) => p.id.toString() === profesorFiltro)) {
        setProfesorFiltro(profesoresDisponibles[0].id.toString());
      }
    } else if (nuevoModo === 'sala') {
      setCursoFiltro('todos');
      setProfesorFiltro('todos');
      setNivelFiltro('todos');
      setTipoActividadFiltro('todos');
      if (salasDisponibles.length > 0 && !salasDisponibles.some((s) => s.nombre === salaFiltro)) {
        setSalaFiltro(salasDisponibles[0].nombre);
      }
    } else {
      setCursoFiltro('todos');
      setProfesorFiltro('todos');
      setSalaFiltro('todos');
    }
  };

  const profesoresFiltradosBusqueda = useMemo(() => {
    const q = busquedaDocente.trim().toLowerCase();
    if (!q) return profesoresDisponibles;
    return profesoresDisponibles.filter((p) => p.nombre.toLowerCase().includes(q));
  }, [profesoresDisponibles, busquedaDocente]);

  const cursoActualIdx = cursosDisponibles.findIndex((c) => c.id.toString() === cursoFiltro);
  const cursoActualObj = cursoActualIdx >= 0 ? cursosDisponibles[cursoActualIdx] : null;
  const profActualIdx = profesoresFiltradosBusqueda.findIndex((p) => p.id.toString() === profesorFiltro);
  const profActualObj = profesoresDisponibles.find((p) => p.id.toString() === profesorFiltro) || null;

  // Evaluar en vivo si soltar `item` en (destDia, destBloque) es: 'origen' | 'libre' | 'intercambio' | 'conflicto'
  const evaluarDestinoDrag = (
    item: HorarioItemDetallado,
    destDia: string,
    destBloque: string
  ): { estado: 'origen' | 'libre' | 'intercambio' | 'conflicto'; motivo?: string; swapItem?: HorarioItemDetallado } => {
    if (item.dia === destDia && item.bloque === destBloque) {
      return { estado: 'origen' };
    }
    if (
      destBloque === BLOQUE_CONSEJO_PROFESORES ||
      destBloque === BLOQUE_CONSEJO_PARVULARIA ||
      item.tipo_actividad === 'CONSEJO_PROFESORES' ||
      item.tipo_actividad === 'CONSEJO_PARVULARIA'
    ) {
      return { estado: 'conflicto', motivo: 'Los bloques de Consejo son inamovibles.' };
    }
    if (!data?.horarios) return { estado: 'libre' };

    const profsItem = [item.profesor_regular_id, item.profesor_pie_id].filter(Boolean) as number[];
    const enDestinoProf = data.horarios.find(
      (h) =>
        h.id !== item.id &&
        h.dia === destDia &&
        h.bloque === destBloque &&
        ((h.profesor_regular_id && profsItem.includes(h.profesor_regular_id)) ||
          (h.profesor_pie_id && profsItem.includes(h.profesor_pie_id)))
    );

    const enDestinoCurso = item.curso_id
      ? data.horarios.find(
          (h) =>
            h.id !== item.id &&
            h.dia === destDia &&
            h.bloque === destBloque &&
            (h.curso_id === item.curso_id || (Array.isArray(h.cursos_ids) && h.cursos_ids.includes(item.curso_id!)))
        )
      : undefined;

    if (!enDestinoProf && !enDestinoCurso) {
      return { estado: 'libre', motivo: 'Soltar para mover aquí' };
    }

    const candidato =
      enDestinoProf && enDestinoCurso
        ? enDestinoProf.id === enDestinoCurso.id
          ? enDestinoProf
          : null
        : enDestinoProf || enDestinoCurso || null;

    if (
      candidato &&
      candidato.tipo_actividad !== 'ELECTIVO' &&
      candidato.tipo_actividad !== 'CONSEJO_PROFESORES' &&
      candidato.tipo_actividad !== 'CONSEJO_PARVULARIA'
    ) {
      const profsCand = [candidato.profesor_regular_id, candidato.profesor_pie_id].filter(Boolean) as number[];
      const choqueProfOrigen = data.horarios.find(
        (h) =>
          h.id !== item.id &&
          h.id !== candidato.id &&
          h.dia === item.dia &&
          h.bloque === item.bloque &&
          ((h.profesor_regular_id && profsCand.includes(h.profesor_regular_id)) ||
            (h.profesor_pie_id && profsCand.includes(h.profesor_pie_id)))
      );
      const choqueCursoOrigen = candidato.curso_id
        ? data.horarios.find(
            (h) =>
              h.id !== item.id &&
              h.id !== candidato.id &&
              h.dia === item.dia &&
              h.bloque === item.bloque &&
              (h.curso_id === candidato.curso_id ||
                (Array.isArray(h.cursos_ids) && h.cursos_ids.includes(candidato.curso_id!)))
          )
        : undefined;

      if (!choqueProfOrigen && !choqueCursoOrigen) {
        return {
          estado: 'intercambio',
          motivo: `Soltar para intercambiar con ${candidato.asignatura || candidato.titulo}`,
          swapItem: candidato,
        };
      }
    }

    if (enDestinoCurso) {
      return {
        estado: 'conflicto',
        motivo: `Tope de curso: ${item.curso_nombre} ya tiene ${enDestinoCurso.asignatura || enDestinoCurso.titulo}.`,
      };
    }
    return {
      estado: 'conflicto',
      motivo: `Tope docente: ya tiene ${enDestinoProf?.asignatura || enDestinoProf?.titulo} en este bloque.`,
    };
  };

  const handleDropEnCelda = async (destDia: string, destBloque: string) => {
    const item = draggedItem;
    setDraggedItem(null);
    setDragOverCelda(null);
    if (!item || ejecutandoMovimiento) return;

    const evalRes = evaluarDestinoDrag(item, destDia, destBloque);
    if (evalRes.estado === 'origen') return;
    if (evalRes.estado === 'conflicto') {
      toast.error(evalRes.motivo || 'No se puede mover a este bloque por conflicto horario.');
      return;
    }

    if (evalRes.estado === 'intercambio' && evalRes.swapItem) {
      const swapTarget = evalRes.swapItem;
      const origDia1 = item.dia;
      const origBloque1 = item.bloque;
      const origDia2 = swapTarget.dia;
      const origBloque2 = swapTarget.bloque;

      // Actualización optimista instantánea (0 ms en pantalla)
      if (onActualizarHorariosLocal) {
        onActualizarHorariosLocal((prev) =>
          prev.map((h) => {
            if (h.id === item.id) {
              return { ...h, dia: origDia2, bloque: origBloque2, posicion_anterior_dia: origDia1, posicion_anterior_bloque: origBloque1 };
            }
            if (h.id === swapTarget.id) {
              return { ...h, dia: origDia1, bloque: origBloque1, posicion_anterior_dia: origDia2, posicion_anterior_bloque: origBloque2 };
            }
            return h;
          })
        );
      }

      try {
        setEjecutandoMovimiento(true);
        const res = await fetch(`${apiBaseUrl}/horarios/intercambiar-bloques`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ horario_id_1: item.id, horario_id_2: swapTarget.id }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.detail || 'Error al intercambiar bloques.');
        registrarAccionHistorial({
          tipo: 'INTERCAMBIAR',
          id1: item.id,
          id2: swapTarget.id,
          etiqueta: `Intercambiar ${item.asignatura || item.titulo} ↔ ${swapTarget.asignatura || swapTarget.titulo}`,
        });
        toast.success(json.message || 'Bloques intercambiados correctamente.', { duration: 2200 });
        if (!onActualizarHorariosLocal && onRecargar) await onRecargar();
      } catch (err: any) {
        // Revertir cambio optimista si hubo error en el servidor
        if (onActualizarHorariosLocal) {
          onActualizarHorariosLocal((prev) =>
            prev.map((h) => {
              if (h.id === item.id) return { ...h, dia: origDia1, bloque: origBloque1 };
              if (h.id === swapTarget.id) return { ...h, dia: origDia2, bloque: origBloque2 };
              return h;
            })
          );
        }
        toast.error(err.message || 'Error al intercambiar bloques.');
      } finally {
        setEjecutandoMovimiento(false);
      }
      return;
    }

    const origDia = item.dia;
    const origBloque = item.bloque;
    if (onActualizarHorariosLocal) {
      onActualizarHorariosLocal((prev) =>
        prev.map((h) =>
          h.id === item.id
            ? { ...h, dia: destDia, bloque: destBloque, posicion_anterior_dia: origDia, posicion_anterior_bloque: origBloque }
            : h
        )
      );
    }

    try {
      setEjecutandoMovimiento(true);
      const res = await fetch(`${apiBaseUrl}/horarios/mover-bloque`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          horario_id: item.id,
          nuevo_dia: destDia,
          nuevo_bloque: destBloque,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || 'Error al mover el bloque.');
      registrarAccionHistorial({
        tipo: 'MOVER',
        horarioId: item.id,
        desdeDia: origDia,
        desdeBloque: origBloque,
        haciaDia: destDia,
        haciaBloque: destBloque,
        etiqueta: `Mover ${item.asignatura || item.titulo} a ${destDia}`,
      });
      toast.success(json.message || 'Bloque movido correctamente.', { duration: 2200 });
      if (!onActualizarHorariosLocal && onRecargar) await onRecargar();
    } catch (err: any) {
      if (onActualizarHorariosLocal) {
        onActualizarHorariosLocal((prev) =>
          prev.map((h) => (h.id === item.id ? { ...h, dia: origDia, bloque: origBloque } : h))
        );
      }
      toast.error(err.message || 'Error al mover el bloque.');
    } finally {
      setEjecutandoMovimiento(false);
    }
  };

  // Mapa de docentes ocupados en el bloque que se está editando/asignando (Detección de topes en tiempo real)
  const docentesOcupadosEnBloque = useMemo(() => {
    if (!modalAsignar.isOpen || !data?.horarios) return new Map<number, string>();
    const map = new Map<number, string>();
    for (const h of data.horarios) {
      if (h.dia === modalAsignar.dia && h.bloque === modalAsignar.bloque) {
        const cur = h.curso_nombre || 'Actividad';
        const asig = h.asignatura || h.titulo || 'Clase';
        const desc = `${cur}: ${asig}`;
        if (h.profesor_regular_id) map.set(h.profesor_regular_id, desc);
        if (h.profesor_pie_id) map.set(h.profesor_pie_id, `${desc} [PIE]`);
      }
    }
    return map;
  }, [modalAsignar.isOpen, modalAsignar.dia, modalAsignar.bloque, data?.horarios]);

  // Mapa de cursos ocupados en el bloque que se está editando/asignando (incluye electivos simultáneos)
  const cursosOcupadosEnBloque = useMemo(() => {
    if (!modalAsignar.isOpen || !data?.horarios) return new Map<number, string>();
    const map = new Map<number, string>();
    for (const h of data.horarios) {
      if (h.dia === modalAsignar.dia && h.bloque === modalAsignar.bloque) {
        const asig = h.asignatura || h.titulo || 'Clase';
        const prof = h.profesor_regular_nombre || 'Docente';
        if (h.curso_id) {
          map.set(h.curso_id, `${asig} (${prof})`);
        }
        if (h.cursos_ids && Array.isArray(h.cursos_ids)) {
          for (const cId of h.cursos_ids) {
            map.set(cId, `Electivos Simultáneos: ${asig}`);
          }
        }
      }
    }
    return map;
  }, [modalAsignar.isOpen, modalAsignar.dia, modalAsignar.bloque, data?.horarios]);

  // Diagnóstico en tiempo real para Mover / Intercambiar Bloques
  const diagnosticoDestino = useMemo(() => {
    if (!modalMover.isOpen || !modalMover.item || !data?.horarios) return null;
    const { item, nuevoDia, nuevoBloque } = modalMover;
    const mismoBloque = item.dia === nuevoDia && item.bloque === nuevoBloque;
    const profId = item.profesor_regular_id || item.profesor_pie_id;

    // Buscar si el mismo profesor ya tiene algo en nuevoDia + nuevoBloque
    const itemEnDestinoMismoProf = data.horarios.find(
      (h) =>
        (h.profesor_regular_id === profId || h.profesor_pie_id === profId) &&
        h.dia === nuevoDia &&
        h.bloque === nuevoBloque &&
        h.id !== item.id
    );

    // Validar topes de curso en destino y en intercambio
    let detalleTopeCurso: string | null = null;
    const cursoIdActual = item.curso_id;
    if (cursoIdActual) {
      const conflictoCursoDestino = data.horarios.find((h) => {
        if (h.id === item.id) return false;
        // Si estamos intercambiando con este bloque, este bloque saldrá de ahí
        if (itemEnDestinoMismoProf && h.id === itemEnDestinoMismoProf.id) return false;
        if (h.dia !== nuevoDia || h.bloque !== nuevoBloque) return false;
        // A) Mismo curso regular
        if (h.curso_id === cursoIdActual) return true;
        // B) El curso está en los electivos simultáneos de ese bloque
        if (h.cursos_ids && Array.isArray(h.cursos_ids) && h.cursos_ids.includes(cursoIdActual)) return true;
        return false;
      });
      if (conflictoCursoDestino) {
        if (conflictoCursoDestino.banda_electiva_id || (conflictoCursoDestino.cursos_ids && conflictoCursoDestino.cursos_ids.includes(cursoIdActual))) {
          detalleTopeCurso = `El curso ${item.curso_nombre || '4° Medio'} está asignado a los Electivos Simultáneos (${conflictoCursoDestino.asignatura || conflictoCursoDestino.titulo}) en este bloque. Los alumnos están divididos en sus asignaturas electivas y no pueden tener otra clase.`;
        } else {
          detalleTopeCurso = `El curso ${item.curso_nombre} ya tiene clase de ${conflictoCursoDestino.asignatura || conflictoCursoDestino.titulo} en este bloque.`;
        }
      }
    }

    // Si es intercambio, validar que el curso del segundo bloque no choque en la posición de origen
    const cId2 = itemEnDestinoMismoProf?.curso_id;
    if (cId2) {
      const conflictoCursoOrigen = data.horarios.find((h) => {
        if (h.id === item.id || h.id === itemEnDestinoMismoProf?.id) return false;
        if (h.dia !== item.dia || h.bloque !== item.bloque) return false;
        if (h.curso_id === cId2) return true;
        if (h.cursos_ids && Array.isArray(h.cursos_ids) && h.cursos_ids.includes(cId2)) return true;
        return false;
      });
      if (conflictoCursoOrigen) {
        detalleTopeCurso = `Al intercambiar, el curso ${itemEnDestinoMismoProf?.curso_nombre} colisiona en ${item.dia} ${item.bloque} con ${conflictoCursoOrigen.asignatura || conflictoCursoOrigen.titulo}.`;
      }
    }

    // Verificar si al mover este bloque fuera de item.dia, el docente queda con 0 bloques en item.dia
    const bloquesProfesorEnDiaOrigen = data.horarios.filter(
      (h) =>
        (h.profesor_regular_id === profId || h.profesor_pie_id === profId) &&
        h.dia === item.dia
    );
    const dejaDiaOrigenLibre = bloquesProfesorEnDiaOrigen.length === 1 && nuevoDia !== item.dia;

    return {
      mismoBloque,
      itemEnDestinoMismoProf,
      detalleTopeCurso,
      dejaDiaOrigenLibre,
      esIntercambioPosible: Boolean(itemEnDestinoMismoProf) && !detalleTopeCurso,
      hayTopeCurso: Boolean(detalleTopeCurso),
    };
  }, [modalMover, data?.horarios]);

  // Lista consolidada de docentes para selector de asignación
  const listaProfesoresParaAsignar = useMemo(() => {
    if (profesoresCompletos && profesoresCompletos.length > 0) {
      return profesoresCompletos.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        esPie: p.tipo === 'PIE',
      }));
    }
    return profesoresDisponibles;
  }, [profesoresCompletos, profesoresDisponibles]);

  // Bloques visibles: NUNCA incluye Consejo de Profesores en la vista de alumnos (cursos)
  const bloquesVisibles = useMemo(() => {
    // Si se está filtrando por un Curso de Alumnos específico:
    if (cursoFiltro !== 'todos' && cursoFiltro !== 'no_lectivas') {
      const cur = cursosDisponibles.find((c) => c.id === Number(cursoFiltro));
      const nom = cur?.nombre.toLowerCase() || '';
      const niv = cur?.nivel;

      if (niv === 'EPJA') return BLOQUES_EPJA;

      if (niv === 'Parvularia') {
        if (nom.includes('pre')) return BLOQUES_DIURNOS.slice(6, 10);
        return BLOQUES_DIURNOS.slice(0, 6);
      }

      // Base según nivel del curso
      let maxBloqueIndex = 8; // Media por defecto: Bloques 1 a 9 (index 0..8, hasta las 16:10)
      if (niv === 'Basica') {
        if (nom.startsWith('1°') || nom.startsWith('2°')) {
          maxBloqueIndex = 5; // 1° y 2° Básico: hasta Bloque 6 (13:10) por defecto
        } else {
          maxBloqueIndex = 7; // 3° a 8° Básico: hasta Bloque 8 (15:25)
        }
      } else if (niv === 'Media') {
        maxBloqueIndex = 8; // 1° a 4° Medio: siempre hasta Bloque 9 (16:10)
      }

      // REGLA DE SEGURIDAD DINÁMICA: Si el curso tiene clases asignadas en bloques posteriores,
      // expandir automáticamente la grilla para que NINGUNA clase quede jamás oculta
      if (data?.horarios && cur?.id) {
        const idCur = cur.id;
        data.horarios.forEach((h) => {
          if (h.curso_id === idCur || (h.cursos_ids && h.cursos_ids.includes(idCur))) {
            const idx = BLOQUES_DIURNOS.indexOf(h.bloque);
            if (idx > maxBloqueIndex) {
              maxBloqueIndex = idx;
            }
          }
        });
      }

      return BLOQUES_DIURNOS.slice(0, maxBloqueIndex + 1);
    }

    if (jornadaFiltro === 'manana') return BLOQUES_DIURNOS.slice(0, 6);
    if (jornadaFiltro === 'tarde') return [...BLOQUES_DIURNOS.slice(6, 10), BLOQUE_CONSEJO_PARVULARIA, BLOQUE_CONSEJO_PROFESORES];
    if (jornadaFiltro === 'epja') return BLOQUES_EPJA;
    return BLOQUES_ORDENADOS;
  }, [jornadaFiltro, cursoFiltro, cursosDisponibles, data?.horarios]);

  // Indexación de celdas matriciales [dia][bloque]
  const matrizHorario = useMemo(() => {
    const mapa: Record<string, Record<string, HorarioItemDetallado[]>> = {};

    DIAS_SEMANA.forEach((dia) => {
      mapa[dia] = {};
      BLOQUES_ORDENADOS.forEach((bloque) => {
        mapa[dia][bloque] = [];
      });
    });

    if (!data?.horarios) return mapa;

    data.horarios.forEach((item) => {
      // 0. Filtro por Nivel Educativo
      if (nivelFiltro !== 'todos') {
        if (item.curso_nivel && item.curso_nivel !== nivelFiltro) return;
      }

      // 1. Filtro por Curso (Soporta electivos multi-curso con cursos_ids)
      if (cursoFiltro !== 'todos') {
        if (cursoFiltro === 'no_lectivas') {
          if (item.curso_id || (item.cursos_ids && item.cursos_ids.length > 0)) return;
        } else {
          const idCursoFiltro = Number(cursoFiltro);
          const coincideDirecto = item.curso_id === idCursoFiltro;
          const coincideMulti = item.cursos_ids && item.cursos_ids.includes(idCursoFiltro);
          if (!coincideDirecto && !coincideMulti) {
            return;
          }
        }
      }

      // 2. Filtro por Docente (Horario personal del profesor)
      if (profesorFiltro !== 'todos') {
        const idProf = Number(profesorFiltro);
        const esRegular = item.profesor_regular_id === idProf;
        const esPie = item.profesor_pie_id === idProf;
        if (!esRegular && !esPie) {
          return;
        }
      }

      // 3. Filtro por Tipo de Actividad
      if (tipoActividadFiltro !== 'todos' && item.tipo_actividad !== tipoActividadFiltro) {
        return;
      }

      if (modoVista === 'sala' && salaFiltro !== 'todos') {
        if ((item.sala || '').trim() !== salaFiltro) return;
      }

      if (mapa[item.dia] && mapa[item.dia][item.bloque]) {
        mapa[item.dia][item.bloque].push(item);
      }
    });

    return mapa;
  }, [data, nivelFiltro, cursoFiltro, profesorFiltro, tipoActividadFiltro, modoVista, salaFiltro]);

  // Estadísticas del Horario
  const metricas = useMemo(() => {
    if (!data?.horarios)
      return { total: 0, regulares: 0, coDocencia: 0, ar: 0, electivos: 0, colab: 0, noLectivas: 0 };
    const h = data.horarios;
    return {
      total: h.length,
      regulares: h.filter((x) => x.tipo_actividad === 'CLASE_REGULAR').length,
      coDocencia: h.filter((x) => x.tipo_actividad === 'CO_DOCENCIA').length,
      ar: h.filter((x) => x.tipo_actividad === 'AULA_RECURSOS').length,
      electivos: h.filter((x) => x.tipo_actividad === 'ELECTIVO').length,
      colab: h.filter((x) => x.tipo_actividad === 'TRABAJO_COLABORATIVO').length,
      noLectivas: h.filter(
        (x) =>
          x.tipo_actividad === 'LEY_20903' ||
          x.tipo_actividad === 'REUNION_COORDINACION' ||
          x.tipo_actividad === 'ATENCION_APODERADOS' ||
          x.tipo_actividad === 'TRABAJO_PEDAGOGICO'
      ).length,
    };
  }, [data]);

  // =========================================================================
  // GENERADOR DE IMPRESIÓN SELECTIVA (POR CURSO O POR PROFESOR)
  // =========================================================================
  const abrirDocumentoImpresion = (tituloDoc: string, paginasHtml: string[]) => {
    const win = window.open('', '_blank', 'width=1200,height=850');
    if (!win) {
      toast.error('Por favor permite las ventanas emergentes en tu navegador para abrir la vista de impresión.');
      return;
    }
    toast.success(`Preparando impresión: ${tituloDoc}`);

    const htmlCompleto = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>${tituloDoc}</title>
  <style>
    @page {
      size: landscape;
      margin: 7mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: 'Segoe UI', Roboto, Arial, sans-serif;
      color: #0f172a;
      background: #f8fafc;
      margin: 0;
      padding: 0;
    }
    .no-print {
      position: sticky;
      top: 0;
      z-index: 50;
      background: #1e293b;
      color: white;
      padding: 10px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      box-shadow: 0 2px 8px rgba(0,0,0,0.2);
    }
    .no-print button {
      cursor: pointer;
      border: none;
      border-radius: 8px;
      padding: 8px 16px;
      font-weight: 700;
      font-size: 13px;
    }
    .btn-print {
      background: #4f46e5;
      color: white;
    }
    .btn-close {
      background: #475569;
      color: white;
      margin-left: 8px;
    }
    .sheet {
      background: white;
      max-width: 1120px;
      margin: 14px auto;
      padding: 12px 16px;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
    }
    .page-break {
      page-break-after: always;
      break-after: page;
    }
    @media print {
      body { background: white; }
      .no-print { display: none !important; }
      .sheet {
        max-width: 100%;
        margin: 0;
        padding: 0;
        border: none;
      }
    }
    .header-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 2px solid #1e293b;
      padding-bottom: 6px;
      margin-bottom: 8px;
    }
    .header-title {
      font-size: 17px;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
    }
    .header-sub {
      font-size: 11px;
      color: #475569;
      margin-top: 2px;
    }
    .badge-meta {
      background: #eef2ff;
      border: 1px solid #c7d2fe;
      color: #312e81;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 700;
      text-align: right;
    }
    table.timetable {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    table.timetable th, table.timetable td {
      border: 1px solid #94a3b8;
      padding: 4px 5px;
      vertical-align: top;
      font-size: 10px;
    }
    table.timetable thead th {
      background: #1e293b;
      color: white;
      font-weight: 700;
      text-transform: uppercase;
      text-align: center;
      padding: 5px;
      font-size: 10.5px;
    }
    .col-bloque {
      width: 118px;
      background: #f1f5f9;
      text-align: center;
      vertical-align: middle !important;
      font-weight: 700;
    }
    .recreo-row td {
      background: #ecfdf5 !important;
      color: #065f46;
      text-align: center;
      font-weight: 700;
      padding: 3px 6px !important;
      font-size: 9.5px;
    }
    .almuerzo-row td {
      background: #fff1f2 !important;
      color: #881337;
      text-align: center;
      font-weight: 700;
      padding: 3px 6px !important;
      font-size: 9.5px;
    }
    .celda-item {
      border-radius: 4px;
      padding: 3px 5px;
      margin-bottom: 2px;
      border-left: 3px solid #64748b;
      background: #f8fafc;
    }
    .celda-item:last-child { margin-bottom: 0; }
    .tipo-CLASE_REGULAR { background: #ffffff; border-left-color: #3b82f6; }
    .tipo-CO_DOCENCIA { background: #f3e8ff; border-left-color: #9333ea; }
    .tipo-AULA_RECURSOS { background: #d1fae5; border-left-color: #059669; }
    .tipo-ELECTIVO { background: #e0e7ff; border-left-color: #4f46e5; }
    .tipo-TRABAJO_COLABORATIVO { background: #e0f2fe; border-left-color: #0284c7; }
    .tipo-LEY_20903 { background: #fef3c7; border-left-color: #d97706; }
    .tipo-REUNION_COORDINACION, .tipo-ATENCION_APODERADOS { background: #f1f5f9; border-left-color: #475569; }
    .tipo-TRABAJO_PEDAGOGICO { background: #ccfbf1; border-left-color: #0d9488; }
    .tipo-CONSEJO_PROFESORES { background: #e0e7ff; border-left-color: #4338ca; font-weight: bold; }
    .asig-title { font-weight: 700; font-size: 10px; color: #0f172a; line-height: 1.15; }
    .asig-sub { font-size: 9px; color: #334155; margin-top: 1px; line-height: 1.15; }
    .desglose-wrapper {
      margin-top: 8px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
    }
    table.desglose-table {
      border-collapse: collapse;
      width: 340px;
      font-size: 10px;
    }
    table.desglose-table th {
      background: #a7d79b;
      color: #0f172a;
      font-weight: 800;
      text-align: left;
      padding: 4px 8px;
      border: 1px solid #1e293b;
      text-transform: uppercase;
    }
    table.desglose-table td {
      border: 1px solid #1e293b;
      padding: 3px 8px;
      font-weight: 600;
    }
    table.desglose-table tr.total-row td {
      font-weight: 800;
      background: #f1f5f9;
      font-size: 10.5px;
    }
    .firma-box {
      flex: 1;
      display: flex;
      justify-content: space-around;
      align-items: flex-end;
      height: 110px;
      padding-bottom: 8px;
      font-size: 10px;
      color: #334155;
    }
    .firma-line {
      border-top: 1px solid #334155;
      width: 180px;
      text-align: center;
      padding-top: 4px;
      font-weight: 600;
    }
    .sheet {
      position: relative;
      overflow: hidden;
    }
    .sheet-watermark {
      position: absolute;
      top: 54%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 310px;
      height: auto;
      opacity: 0.085;
      pointer-events: none;
      z-index: 10;
      user-select: none;
    }
  </style>
</head>
<body>
  <div class="no-print">
    <div>
      <strong>Vista Previa de Impresión</strong> — ${tituloDoc} (${paginasHtml.length} hoja${paginasHtml.length > 1 ? 's' : ''})
    </div>
    <div>
      <button class="btn-print" onclick="window.print()">Imprimir / Guardar PDF</button>
      <button class="btn-close" onclick="window.close()">Cerrar</button>
    </div>
  </div>
  ${paginasHtml.join('\n')}
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 250);
    };
  </script>
</body>
</html>`;

    win.document.open();
    win.document.write(htmlCompleto);
    win.document.close();
  };

  // Imprimir uno o varios Cursos específicos
  const handleImprimirCursos = (idsCursos: number[]) => {
    if (!data?.horarios || idsCursos.length === 0) return;

    const paginas: string[] = [];

    idsCursos.forEach((idCurso, idx) => {
      const cursoInfo = cursosDisponibles.find((c) => c.id === idCurso);
      if (!cursoInfo) return;

      const itemsCurso = data.horarios.filter(
        (h) =>
          (h.curso_id === idCurso || (h.cursos_ids && h.cursos_ids.includes(idCurso))) &&
          h.tipo_actividad !== 'AULA_RECURSOS'
      );
      const itemsAR = data.horarios.filter(
        (h) => h.curso_id === idCurso && h.tipo_actividad === 'AULA_RECURSOS'
      );

      // Determinar bloques aplicables a este curso
      const nom = cursoInfo.nombre.trim();
      const niv = cursoInfo.nivel;
      let bloquesCurso: string[] = BLOQUES_DIURNOS.slice(0, 9);
      let infoSalida = 'Lun a Jue: 08:00 - 16:10 | Viernes: 08:00 - 13:00';

      if (niv === 'EPJA') {
        bloquesCurso = BLOQUES_EPJA;
        infoSalida = 'Lunes a Viernes: 18:00 - 20:15 (Jornada Vespertina)';
      } else if (niv === 'Parvularia') {
        if (nom.toLowerCase().includes('pre')) {
          bloquesCurso = BLOQUES_DIURNOS.slice(6, 10);
          infoSalida = 'Jornada Tarde: 12:55 - 15:55 (Salida Oficial 15:55)';
        } else {
          bloquesCurso = BLOQUES_DIURNOS.slice(0, 6);
          infoSalida = 'Jornada Mañana: 08:00 - 12:55 (Salida Oficial 12:55)';
        }
      } else if (niv === 'Basica') {
        if (nom.startsWith('1°') || nom.startsWith('2°')) {
          const tieneTarde = data?.horarios?.some(
            (h) => (h.curso_id === cursoInfo.id || h.cursos_ids?.includes(cursoInfo.id)) &&
                   ['Bloque 7', 'Bloque 8', 'Bloque 9'].some((b) => h.bloque.includes(b))
          );
          if (tieneTarde) {
            bloquesCurso = BLOQUES_DIURNOS.slice(0, 8);
            infoSalida = 'Lun a Jue: 08:00 - 15:25 | Viernes: 08:00 - 13:00';
          } else {
            bloquesCurso = BLOQUES_DIURNOS.slice(0, 6);
            infoSalida = 'Lun a Jue: 08:00 - 13:10 | Viernes: 08:00 - 13:00';
          }
        } else {
          bloquesCurso = BLOQUES_DIURNOS.slice(0, 8);
          infoSalida = 'Lun a Jue: 08:00 - 15:25 | Viernes: 08:00 - 13:00';
        }
      }

      const filasHtml = bloquesCurso
        .map((bloque) => {
          const bNombre = bloque.split('(')[0].trim();
          const bHora = bloque.includes('(') ? bloque.split('(')[1].replace(')', '').trim() : '';

          let separadorSuperior = '';
          if (bloque.startsWith('Bloque 3')) {
            separadorSuperior = `<tr class="recreo-row"><td>09:30 - 09:50</td><td colspan="5">PRIMER RECREO (20 MINUTOS)</td></tr>`;
          } else if (bloque.startsWith('Bloque 5')) {
            separadorSuperior = `<tr class="recreo-row"><td>11:20 - 11:40</td><td colspan="5">SEGUNDO RECREO (20 MINUTOS)</td></tr>`;
          } else if (bloque.startsWith('Bloque 7') && !nom.toLowerCase().includes('pre')) {
            separadorSuperior = `<tr class="almuerzo-row"><td>13:10 - 13:55</td><td colspan="5">ALMUERZO INSTITUCIONAL (45 MINUTOS)</td></tr>`;
          }

          const celdasDias = DIAS_SEMANA.map((dia) => {
            const acts = itemsCurso.filter((x) => x.dia === dia && x.bloque === bloque);
            const ars = itemsAR.filter((x) => x.dia === dia && x.bloque === bloque);

            if (acts.length === 0 && ars.length === 0) {
              return `<td style="background:#f8fafc; color:#cbd5e1; text-align:center; vertical-align:middle;">—</td>`;
            }

            // Si es Banda Electiva, agrupar los electivos simultáneos en una sola tarjeta compacta
            const electivos = acts.filter((a) => a.tipo_actividad === 'ELECTIVO');
            const normales = acts.filter((a) => a.tipo_actividad !== 'ELECTIVO');

            const htmlNormales = normales
              .map(
                (a) => `
              <div class="celda-item tipo-${a.tipo_actividad}">
                <div class="asig-title">${a.asignatura || a.titulo}</div>
                <div class="asig-sub">Docente: ${a.profesor_regular_nombre || ''}</div>
                ${a.sala ? `<div class="asig-sub" style="color:#4338ca; font-weight:700;">Sala: ${a.sala}</div>` : ''}
                ${a.profesor_pie_nombre
                    ? `<div class="asig-sub" style="color:#6b21a8; font-weight:700;">PIE: ${a.profesor_pie_nombre}</div>`
                    : ''
                  }
              </div>`
              )
              .join('');

            const htmlElectivos =
              electivos.length > 0
                ? `<div class="celda-item tipo-ELECTIVO">
                    <div class="asig-title">Plan Diferenciado (Electivos):</div>
                    ${electivos
                  .map(
                    (e) =>
                      `<div class="asig-sub">• <strong>${(e.titulo || '').replace('Electivo: ', '')}</strong> (${e.profesor_regular_nombre?.split(' ')[0] || ''
                      })${e.sala ? ` <span style="color:#4338ca; font-weight:700;">Sala: ${e.sala}</span>` : ''}</div>`
                  )
                  .join('')}
                  </div>`
                : '';

            const htmlAR = ars
              .map(
                (ar) => `
              <div class="celda-item tipo-AULA_RECURSOS">
                <div class="asig-sub" style="color:#065f46; font-weight:700;">Apoyo AR: ${ar.profesor_regular_nombre || ar.profesor_pie_nombre || ''
                  }</div>
              </div>`
              )
              .join('');

            return `<td>${htmlNormales}${htmlElectivos}${htmlAR}</td>`;
          }).join('');

          return `${separadorSuperior}
            <tr>
              <td class="col-bloque">
                <div>${bNombre}</div>
                <div style="font-size:9px; color:#475569; font-weight:600;">${bHora}</div>
              </td>
              ${celdasDias}
            </tr>`;
        })
        .join('');

      const claseSalto = idx < idsCursos.length - 1 ? 'sheet page-break' : 'sheet';
      paginas.push(`
        <div class="${claseSalto}">
          <img src="/logocolor.png" alt="" class="sheet-watermark" onerror="this.style.display='none'" />
          <div class="header-box">
            <div style="display: flex; align-items: center; gap: 12px;">
              <img src="/logocolor.png" alt="Logo Colegio" style="height: 52px; width: auto; object-fit: contain; border-radius: 6px;" onerror="this.src='/Logo.png'; this.onerror=null;" />
              <div>
                <h1 class="header-title">HORARIO DE CLASES — CURSO: ${cursoInfo.nombre.toUpperCase()}</h1>
                <div class="header-sub">Colegio A-Lafken • Nivel: ${cursoInfo.nivel} • ${infoSalida}</div>
              </div>
            </div>
            <div class="badge-meta">
              Total Bloques: ${itemsCurso.filter((x) => x.tipo_actividad !== 'ELECTIVO').length + (itemsCurso.some((x) => x.tipo_actividad === 'ELECTIVO') ? 6 : 0)} blq/sem
            </div>
          </div>
          <table class="timetable">
            <thead>
              <tr>
                <th style="width:118px;">Bloque / Hora</th>
                ${DIAS_SEMANA.map((d) => `<th>${d}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${filasHtml}
            </tbody>
          </table>
          <div class="desglose-wrapper" style="margin-top:14px;">
            <div style="font-size:9.5px; color:#475569;">
              <strong>Convenciones:</strong> Co-Docencia PIE en aula • Atención en Aula de Recursos (AR) • Electivos simultáneos 3° y 4° Medio.
            </div>
            <div class="firma-box" style="height:45px;">
              <div class="firma-line">Profesor(a) Jefe</div>
              <div class="firma-line">UTP / Dirección</div>
            </div>
          </div>
        </div>
      `);
    });

    abrirDocumentoImpresion(
      idsCursos.length === 1
        ? `Horario Curso ${cursosDisponibles.find((c) => c.id === idsCursos[0])?.nombre || ''}`
        : `Horarios de Cursos (${idsCursos.length})`,
      paginas
    );
  };

  // Imprimir uno o varios Profesores específicos (con su tabla DESGLOSE CARGA HORARIA)
  const handleImprimirProfesores = (idsProfs: number[]) => {
    if (!data?.horarios || idsProfs.length === 0) return;

    const paginas: string[] = [];

    idsProfs.forEach((idProf, idx) => {
      const profBasic = profesoresDisponibles.find((p) => p.id === idProf);
      const profFull = profesoresCompletos.find((p) => p.id === idProf);
      const nombreProf = profFull?.nombre || profBasic?.nombre || `Docente #${idProf}`;
      const esPie = profFull ? profFull.tipo === 'PIE' : profBasic?.esPie || false;

      const itemsProf = data.horarios.filter(
        (h) => h.profesor_regular_id === idProf || h.profesor_pie_id === idProf
      );

      // Determinar si el profesor tiene bloques en EPJA, Bloque 10 o Consejo de Profesores
      const tieneEpja = itemsProf.some((h) => h.bloque.includes('EPJA'));
      const tieneBloque10 = itemsProf.some((h) => h.bloque.includes('Bloque 10'));
      const tieneConsejoGeneral = itemsProf.some((h) => h.bloque === BLOQUE_CONSEJO_PROFESORES);
      const tieneConsejoParvularia = itemsProf.some((h) => h.bloque === BLOQUE_CONSEJO_PARVULARIA);
      const bloquesProf = [
        ...BLOQUES_DIURNOS.slice(0, tieneBloque10 ? 10 : 9),
        ...(tieneConsejoParvularia ? [BLOQUE_CONSEJO_PARVULARIA] : []),
        ...(tieneConsejoGeneral ? [BLOQUE_CONSEJO_PROFESORES] : []),
        ...(tieneEpja ? BLOQUES_EPJA : []),
      ];

      const filasHtml = bloquesProf
        .map((bloque) => {
          const bNombre = bloque.split('(')[0].trim();
          const bHora = bloque.includes('(') ? bloque.split('(')[1].replace(')', '').trim() : '';

          let separadorSuperior = '';
          if (bloque.startsWith('Bloque 3')) {
            separadorSuperior = `<tr class="recreo-row"><td>09:30 - 09:50</td><td colspan="5">PRIMER RECREO (20 MINUTOS)</td></tr>`;
          } else if (bloque.startsWith('Bloque 5')) {
            separadorSuperior = `<tr class="recreo-row"><td>11:20 - 11:40</td><td colspan="5">SEGUNDO RECREO (20 MINUTOS)</td></tr>`;
          } else if (bloque.startsWith('Bloque 7')) {
            separadorSuperior = `<tr class="almuerzo-row"><td>13:10 - 13:55</td><td colspan="5">ALMUERZO INSTITUCIONAL (45 MINUTOS)</td></tr>`;
          } else if (bloque === BLOQUE_CONSEJO_PARVULARIA) {
            separadorSuperior = `<tr class="recreo-row" style="background:#fce7f3 !important; color:#831843; font-weight:bold;"><td>15:55 - 17:00</td><td colspan="5">CONSEJO TÉCNICO PARVULARIA • RÉGIMEN QUINCENAL ALTERNADO (JUEVES)</td></tr>`;
          } else if (bloque === BLOQUE_CONSEJO_PROFESORES) {
            separadorSuperior = `<tr class="recreo-row" style="background:#e0e7ff !important; color:#312e81; font-weight:bold;"><td>16:30 - 18:30</td><td colspan="5">CONSEJO DE PROFESORES • REUNIÓN GENERAL DOCENTE (MARTES)</td></tr>`;
          } else if (bloque.includes('Bloque 11 EPJA')) {
            separadorSuperior = `<tr class="recreo-row" style="background:#1e293b !important; color:#fde68a;"><td>17:00 - 21:50</td><td colspan="5">JORNADA VESPERTINA — EPJA (BLOQUES DE 90 MINUTOS)</td></tr>`;
          } else if (bloque.includes('Bloque 12 EPJA')) {
            separadorSuperior = `<tr class="recreo-row" style="background:#f1f5f9 !important; color:#475569; font-size:11px;"><td>18:30 - 18:40</td><td colspan="5">RECREO INTERMEDIO (10 MINUTOS)</td></tr>`;
          } else if (bloque.includes('Bloque 13 EPJA')) {
            separadorSuperior = `<tr class="recreo-row" style="background:#f1f5f9 !important; color:#475569; font-size:11px;"><td>20:10 - 20:20</td><td colspan="5">RECREO NOCTURNO (10 MINUTOS)</td></tr>`;
          }

          const celdasDias = DIAS_SEMANA.map((dia) => {
            const acts = itemsProf.filter((x) => x.dia === dia && x.bloque === bloque);
            if (acts.length === 0) {
              return `<td style="background:#f8fafc; color:#cbd5e1; text-align:center; vertical-align:middle;">—</td>`;
            }

            const htmlActs = acts
              .map((a) => {
                let etiquetaCurso = a.curso_nombre && !a.curso_nombre.includes('Sin curso') ? a.curso_nombre : '';
                let subInfo = '';
                if (a.tipo_actividad === 'CO_DOCENCIA') {
                  subInfo =
                    a.profesor_pie_id === idProf
                      ? `Co-Docencia con: ${a.profesor_regular_nombre || ''}`
                      : `PIE: ${a.profesor_pie_nombre || ''}`;
                } else if (a.tipo_actividad === 'AULA_RECURSOS') {
                  subInfo = 'Aula de Recursos (AR)';
                } else if (a.tipo_actividad === 'TRABAJO_COLABORATIVO') {
                  subInfo = 'Equipo Colaborativo Dec. 170';
                }

                return `
                  <div class="celda-item tipo-${a.tipo_actividad}">
                    <div class="asig-title">
                      ${etiquetaCurso ? `<span style="color:#1e40af;">[${etiquetaCurso}]</span> ` : ''}${a.asignatura || a.titulo
                  }
                    </div>
                    ${a.sala ? `<div class="asig-sub" style="color:#4338ca; font-weight:700;">Sala: ${a.sala}</div>` : ''}
                    ${subInfo ? `<div class="asig-sub">${subInfo}</div>` : ''}
                  </div>`;
              })
              .join('');

            return `<td>${htmlActs}</td>`;
          }).join('');

          return `${separadorSuperior}
            <tr>
              <td class="col-bloque">
                <div>${bNombre}</div>
                <div style="font-size:9px; color:#475569; font-weight:600;">${bHora}</div>
              </td>
              ${celdasDias}
            </tr>`;
        })
        .join('');

      // Construir tabla oficial DESGLOSE CARGA HORARIA (en horas y minutos)
      let tablaDesgloseHtml = '';
      if (incluirDesgloseProf && profFull) {
        const minLectivos =
          profFull.minutos_lectivos_manual != null
            ? profFull.minutos_lectivos_manual
            : profFull.minutos_aula_asignados || 0;
        const minLey = profFull.minutos_ley_20903 ?? (profFull.horas_ley_20903 || 0) * 45;
        const minCoord = profFull.minutos_coordinacion ?? (profFull.horas_coordinacion || 0) * 45;
        const minReunion = profFull.minutos_reunion_pie ?? (profFull.horas_atencion_apoderados || 0) * 45;
        const minTrabPed = profFull.minutos_trabajo_pedagogico ?? (profFull.horas_trabajo_pedagogico || 0) * 45;
        const minColab =
          (profFull.minutos_colaborativo_pie || 0) > 0
            ? profFull.minutos_colaborativo_pie || 0
            : profFull.minutos_colaborativo_calculados || 0;
        const minRecreo = profFull.minutos_recreo ?? 170;
        const totalMin = minLectivos + minLey + minCoord + minReunion + minTrabPed + minColab + minRecreo;

        tablaDesgloseHtml = `
          <table class="desglose-table">
            <thead>
              <tr>
                <th colspan="2">DESGLOSE CARGA HORARIA</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>HORAS LECTIVAS</td>
                <td>${formatearMinutos(minLectivos)}</td>
              </tr>
              <tr>
                <td>LEY 20.903</td>
                <td>${formatearMinutos(minLey)}</td>
              </tr>
              <tr>
                <td>CONSEJO DE PROFESORES / COORDINACIÓN</td>
                <td>${formatearMinutos(minCoord)}</td>
              </tr>
              <tr>
                <td>${esPie ? 'REUNIÓN PIE' : 'ATENCIÓN APODERADOS / REUNIÓN'}</td>
                <td>${formatearMinutos(minReunion)}</td>
              </tr>
              <tr>
                <td>TRABAJO PEDAGÓGICO</td>
                <td>${formatearMinutos(minTrabPed)}</td>
              </tr>
              <tr>
                <td>COLABORATIVO PIE</td>
                <td>${formatearMinutos(minColab)}</td>
              </tr>
              <tr>
                <td>RECREO</td>
                <td>${formatearMinutos(minRecreo)}</td>
              </tr>
              <tr class="total-row">
                <td>TOTAL</td>
                <td>${formatearMinutos(totalMin)} (Contrato: ${profFull.horas_contrato}h)</td>
              </tr>
            </tbody>
          </table>
        `;
      }

      const claseSalto = idx < idsProfs.length - 1 ? 'sheet page-break' : 'sheet';
      paginas.push(`
        <div class="${claseSalto}">
          <img src="/logocolor.png" alt="" class="sheet-watermark" onerror="this.style.display='none'" />
          <div class="header-box">
            <div style="display: flex; align-items: center; gap: 12px;">
              <img src="/logocolor.png" alt="Logo Colegio" style="height: 52px; width: auto; object-fit: contain; border-radius: 6px;" onerror="this.src='/Logo.png'; this.onerror=null;" />
              <div>
                <h1 class="header-title">HORARIO DOCENTE — ${nombreProf.toUpperCase()}</h1>
                <div class="header-sub">
                  Colegio A-Lafken • ${esPie ? 'Educador(a) Diferencial PIE' : 'Docente de Aula Regular'} • Jornada: ${profFull?.jornada_laboral || 'COMPLETA'
        }
                </div>
              </div>
            </div>
            <div class="badge-meta">
              Contrato: ${profFull?.horas_contrato || 40} Horas Cronológicas
            </div>
          </div>
          <table class="timetable">
            <thead>
              <tr>
                <th style="width:118px;">Bloque / Hora</th>
                ${DIAS_SEMANA.map((d) => `<th>${d}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${filasHtml}
            </tbody>
          </table>
          <div class="desglose-wrapper">
            ${tablaDesgloseHtml}
            <div class="firma-box">
              <div class="firma-line">Firma Docente</div>
              <div class="firma-line">Firma UTP / Dirección</div>
            </div>
          </div>
        </div>
      `);
    });

    abrirDocumentoImpresion(
      idsProfs.length === 1
        ? `Horario Docente ${profesoresDisponibles.find((p) => p.id === idsProfs[0])?.nombre || ''}`
        : `Horarios Docentes (${idsProfs.length})`,
      paginas
    );
  };

  const renderBadgeNivel = (nivel?: string) => {
    switch (nivel) {
      case 'Parvularia':
        return (
          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-pink-100 text-pink-800 border border-pink-200">
            Parvularia
          </span>
        );
      case 'Media':
        return (
          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
            Media
          </span>
        );
      case 'EPJA':
        return (
          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
            EPJA
          </span>
        );
      default:
        return (
          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
            Básica
          </span>
        );
    }
  };

  // Botones de acción contextual para cada bloque del horario (Mover / Intercambiar o Eliminar)
  const renderAccionesBloque = (item: HorarioItemDetallado) => {
    if (item.tipo_actividad === 'CONSEJO_PROFESORES' || item.tipo_actividad === 'CONSEJO_PARVULARIA') {
      return null;
    }
    const puedeFijar =
      item.tipo_actividad === 'CLASE_REGULAR' ||
      item.tipo_actividad === 'CO_DOCENCIA' ||
      item.tipo_actividad === 'ELECTIVO';
    const estaFijo = Boolean(item.bloque_fijo);

    return (
      <div className="flex items-center gap-1 shrink-0">
        {puedeFijar && (
          <button
            type="button"
            onClick={(e) => handleToggleFijarBloque(item, e)}
            className={`rounded font-bold text-[10px] p-1 transition cursor-pointer border shadow-2xs flex items-center ${
              estaFijo
                ? 'bg-amber-100 text-amber-800 border-amber-400 hover:bg-amber-200 opacity-100'
                : 'bg-white/90 text-slate-500 border-slate-200 hover:text-amber-700 hover:border-amber-300 opacity-0 group-hover:opacity-100'
            }`}
            title={
              estaFijo
                ? 'Bloque fijado con candado (el motor respetará este horario al regenerar). Clic para desfijar.'
                : 'Fijar con candado para que el motor no mueva este bloque al regenerar'
            }
          >
            {estaFijo ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
          </button>
        )}
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
          {item.posicion_anterior_dia && (
            <button
              type="button"
              onClick={(e) => handleRevertirBloque(item, e)}
              className="text-amber-800 hover:text-amber-950 hover:bg-amber-100 rounded font-bold text-[10px] px-1.5 py-0.5 transition cursor-pointer border border-amber-300 bg-amber-50 shadow-2xs flex items-center gap-0.5"
              title={`Deshacer movimiento (volver a ${item.posicion_anterior_dia} ${item.posicion_anterior_bloque ? item.posicion_anterior_bloque.split('(')[0].trim() : ''})`}
            >
              ↩ Deshacer
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleAbrirModalMover(item);
            }}
            className="text-indigo-700 hover:text-indigo-900 hover:bg-indigo-100 rounded font-bold text-[10px] px-1.5 py-0.5 transition cursor-pointer border border-indigo-200 bg-white/90 shadow-2xs"
            title="Mover o intercambiar este bloque para consolidar jornada o liberar el día"
          >
            ↔ Mover
          </button>
          <button
            type="button"
            onClick={(e) => handleAbrirGestionarQuitar(item, e)}
            className="text-slate-400 hover:text-rose-600 font-bold text-xs p-0.5 cursor-pointer ml-0.5"
            title="Quitar, reacomodar o eliminar este bloque"
          >
            ✕
          </button>
        </div>
      </div>
    );
  };

  // Estilo visual según tipo de actividad
  const renderTarjetaActividad = (item: HorarioItemDetallado) => {
    switch (item.tipo_actividad) {
      // 1. BANDA ELECTIVA SIMULTÁNEA (3° Y 4° MEDIO)
      case 'ELECTIVO':
        return (
          <div
            key={item.id}
            className="group relative rounded-lg p-2.5 bg-indigo-50 border border-indigo-300 shadow-xs hover:border-indigo-400 transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-indigo-950 bg-indigo-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
                Electivo Simultáneo
              </span>
              <div className="flex items-center gap-1">
                <span className="text-[9px] font-bold text-indigo-700 truncate max-w-[75px]">
                  {item.curso_nombre || '3°/4° Medio'}
                </span>
                {renderAccionesBloque(item)}
              </div>
            </div>
            <h4 className="text-xs font-bold text-indigo-950 leading-tight">
              {item.titulo?.replace('Electivo: ', '') || item.asignatura}
            </h4>
            {item.sala && (
              <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-indigo-900 bg-white/95 border border-indigo-200 px-2 py-0.5 rounded-md shadow-2xs">
                <span>Sala: {item.sala}</span>
              </div>
            )}
            <div className="mt-1.5 pt-1.5 border-t border-indigo-200/70 text-[10px] text-slate-700 flex items-center gap-1 truncate">
              <span className="font-semibold truncate">{item.profesor_regular_nombre}</span>
            </div>
          </div>
        );

      // 2. CO-DOCENCIA PIE
      case 'CO_DOCENCIA':
        return (
          <div
            key={item.id}
            className="group relative rounded-lg p-2.5 bg-purple-50 border border-purple-300 shadow-xs hover:border-purple-400 transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="font-bold text-xs text-purple-950 truncate">
                {item.curso_nombre}
              </span>
              <div className="flex items-center gap-1">
                {renderBadgeNivel(item.curso_nivel as string)}
                {renderAccionesBloque(item)}
              </div>
            </div>
            <h4 className="text-xs font-bold text-slate-900 leading-tight">
              {item.asignatura}
            </h4>
            {item.sala && (
              <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-bold text-purple-900 bg-white/80 border border-purple-200 px-1.5 py-0.5 rounded">
                <span>Sala: {item.sala}</span>
              </div>
            )}
            <div className="mt-1.5 pt-1.5 border-t border-purple-200/80 space-y-0.5">
              <span className="inline-flex items-center gap-1 text-[9px] font-bold text-purple-900 bg-purple-200/90 px-1.5 py-0.5 rounded">
                Co-Docencia PIE
              </span>
              <div className="text-[10px] text-slate-700 truncate">
                Docente: {item.profesor_regular_nombre}
              </div>
              <div className="text-[10px] font-semibold text-purple-950 truncate">
                PIE: {item.profesor_pie_nombre}
              </div>
            </div>
          </div>
        );

      // 3. AULA DE RECURSOS (AR)
      case 'AULA_RECURSOS':
        return (
          <div
            key={item.id}
            className="group relative rounded-lg p-2.5 bg-emerald-50 border border-emerald-300 shadow-xs hover:border-emerald-400 transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-bold text-emerald-900 bg-emerald-200/80 px-1.5 py-0.5 rounded">
                Aula Recursos (AR)
              </span>
              <div className="flex items-center gap-1">
                <span className="text-[9px] font-semibold text-emerald-800">
                  {item.curso_nombre}
                </span>
                {renderAccionesBloque(item)}
              </div>
            </div>
            <h4 className="text-xs font-semibold text-emerald-950 mt-1">
              {item.titulo}
            </h4>
            {item.sala && (
              <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-bold text-emerald-900 bg-white/80 border border-emerald-200 px-1.5 py-0.5 rounded">
                <span>Sala: {item.sala}</span>
              </div>
            )}
            <div className="mt-1 text-[10px] text-emerald-800 font-medium truncate">
              Educadora: {item.profesor_regular_nombre || item.profesor_pie_nombre}
            </div>
          </div>
        );

      // 4. TRABAJO COLABORATIVO (DECRETO 170)
      case 'TRABAJO_COLABORATIVO':
        return (
          <div
            key={item.id}
            className="group relative rounded-lg p-2.5 bg-sky-50 border border-sky-300 shadow-xs hover:border-sky-400 transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-sky-900 bg-sky-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
                Colaborativo Dec. 170
              </span>
              {renderAccionesBloque(item)}
            </div>
            <h4 className="text-xs font-bold text-sky-950 mt-1">
              {item.titulo?.replace('Colaborativo: ', '') || 'Planificación PIE / Docente'}
            </h4>
            {item.sala && (
              <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-sky-900 bg-white/95 border border-sky-300 px-2 py-0.5 rounded-md shadow-2xs">
                <span>Sala: {item.sala}</span>
              </div>
            )}
            <div className="mt-1 text-[10px] text-sky-900 space-y-0.5">
              {item.profesores_nombres && item.profesores_nombres.length > 0 ? (
                item.profesores_nombres.map((name, i) => (
                  <div key={i} className="truncate font-medium">
                    • {name}
                  </div>
                ))
              ) : (
                <div className="truncate font-medium">Docente: {item.profesor_regular_nombre}</div>
              )}
            </div>
          </div>
        );

      // 5. LEY 20.903
      case 'LEY_20903':
        return (
          <div
            key={item.id}
            className="group relative rounded-lg p-2.5 bg-amber-50 border border-amber-300 shadow-xs hover:border-amber-400 transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-amber-900 bg-amber-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
                Ley 20.903
              </span>
              {renderAccionesBloque(item)}
            </div>
            <h4 className="text-xs font-bold text-amber-950 mt-1">
              Horas No Lectivas
            </h4>
            <div className="mt-1 text-[10px] text-amber-900 font-medium truncate">
              {item.profesor_regular_nombre || item.titulo}
            </div>
          </div>
        );

      // 6. TRABAJO PEDAGÓGICO INSTITUCIONAL
      case 'TRABAJO_PEDAGOGICO':
        return (
          <div
            key={item.id}
            className="group relative rounded-lg p-2.5 bg-teal-50 border border-teal-300 shadow-xs hover:border-teal-400 transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-teal-900 bg-teal-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
                Trabajo Pedagógico
              </span>
              {renderAccionesBloque(item)}
            </div>
            <h4 className="text-xs font-bold text-teal-950 mt-1">
              {item.titulo}
            </h4>
            <div className="mt-1 text-[10px] text-teal-800 font-medium truncate">
              {item.profesor_regular_nombre || 'Docente'}
            </div>
          </div>
        );

      // 7. COORDINACIÓN / APODERADOS
      case 'REUNION_COORDINACION':
      case 'ATENCION_APODERADOS':
        return (
          <div
            key={item.id}
            className="group relative rounded-xl p-2.5 bg-slate-100 border border-slate-300 shadow-sm hover:border-slate-400 transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-bold text-slate-700 bg-slate-200 px-1.5 py-0.5 rounded uppercase">
                {item.tipo_actividad === 'REUNION_COORDINACION' ? 'Coordinación' : 'Apoderados'}
              </span>
              {renderAccionesBloque(item)}
            </div>
            <h4 className="text-xs font-semibold text-slate-900 mt-1">
              {item.titulo}
            </h4>
            <div className="mt-1 text-[10px] text-slate-600 font-medium truncate">
              {item.profesor_regular_nombre}
            </div>
          </div>
        );

      // 8. CONSEJO DE PROFESORES (INAMOVIBLE MARTES 16:30 - 18:30)
      case 'CONSEJO_PROFESORES':
        return (
          <div
            key={item.id}
            className="rounded-lg p-2.5 bg-slate-900 border border-slate-700 text-white shadow-xs"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-black text-indigo-950 bg-indigo-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
                Consejo Docente
              </span>
              <span className="text-[9px] font-bold text-indigo-800 bg-white/80 px-1 rounded">
                Martes
              </span>
            </div>
            <h4 className="text-xs font-black text-indigo-950 leading-tight">
              Consejo de Profesores
            </h4>
            <div className="text-[10px] text-indigo-700 font-bold mt-1">
              16:30 - 18:30 • Inamovible
            </div>
            {item.sala && (
              <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-bold text-indigo-900 bg-white/90 border border-indigo-300 px-1.5 py-0.5 rounded">
                <span>Sala: {item.sala}</span>
              </div>
            )}
            <div className="mt-1 text-[10px] text-slate-700 font-semibold truncate border-t border-indigo-200/70 pt-1">
              Planta Docente • {item.profesor_regular_nombre || 'General'}
            </div>
          </div>
        );

      // 9. CONSEJO TÉCNICO PARVULARIA (JUEVES 15:55 - 17:00 QUINCENAL ALTERNADO)
      case 'CONSEJO_PARVULARIA':
        return (
          <div
            key={item.id}
            className="rounded-lg p-2.5 bg-slate-900 border border-slate-700 text-white shadow-xs"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-black text-rose-950 bg-rose-200 px-1.5 py-0.5 rounded uppercase tracking-wider">
                Consejo Parvularia
              </span>
              <span className="text-[9px] font-bold text-amber-950 bg-amber-200 px-1.5 py-0.5 rounded">
                Quincenal Jueves
              </span>
            </div>
            <h4 className="text-xs font-black text-white leading-tight">
              {item.titulo || 'Consejo Técnico Parvularia'}
            </h4>
            <div className="text-[10px] text-rose-300 font-bold mt-1">
              15:55 - 17:00 • Rotativo cada 15 días
            </div>
            {item.profesor_regular_nombre && (
              <div className="text-[10px] text-slate-300 font-medium mt-0.5 truncate">
                Educadora: {item.profesor_regular_nombre}
              </div>
            )}
            {item.sala && (
              <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-bold text-slate-200 bg-slate-800 border border-slate-700 px-1.5 py-0.5 rounded">
                <span>Sala: {item.sala}</span>
              </div>
            )}
            <div className="mt-1 text-[9px] text-amber-200/90 font-semibold truncate border-t border-slate-700 pt-1">
              {item.titulo?.includes('Semana A') ? 'Semana A: Kínder • Romina Lemus' : 'Semana B: Pre-Kínder • Rossie Dunn'}
            </div>
          </div>
        );

      // 10. TURNO DE PATIO
      case 'TURNO_PATIO':
        return (
          <div
            key={item.id}
            className="group relative rounded-xl p-2.5 bg-amber-50 hover:bg-amber-100/70 border border-amber-300 shadow-xs transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-amber-900 bg-amber-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
                Turno de Patio
              </span>
              {renderAccionesBloque(item)}
            </div>
            <h4 className="text-xs font-bold text-amber-950 mt-0.5">
              {item.titulo || 'Cuidado y Vigilancia de Recreo'}
            </h4>
            {item.sala && (
              <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-bold text-amber-900 bg-white/90 border border-amber-200 px-1.5 py-0.5 rounded">
                <span>Sector: {item.sala}</span>
              </div>
            )}
            <div className="mt-1 text-[10px] text-amber-800 font-medium truncate">
              Docente: {item.profesor_regular_nombre || 'Docente'}
            </div>
          </div>
        );

      // 11. REFUERZO PEDAGÓGICO
      case 'REFUERZO_PEDAGOGICO':
        return (
          <div
            key={item.id}
            className="group relative rounded-xl p-2.5 bg-blue-50 hover:bg-blue-100/70 border border-blue-300 shadow-xs transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-blue-900 bg-blue-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
                Refuerzo Pedagógico
              </span>
              {renderAccionesBloque(item)}
            </div>
            <h4 className="text-xs font-bold text-blue-950 mt-0.5">
              {item.titulo || item.asignatura || 'Refuerzo de Aprendizajes'}
            </h4>
            {item.curso_nombre && (
              <div className="text-[10px] text-blue-800 font-bold mt-0.5">
                {item.curso_nombre}
              </div>
            )}
            {item.sala && (
              <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-bold text-blue-900 bg-white/90 border border-blue-200 px-1.5 py-0.5 rounded">
                <span>Sala: {item.sala}</span>
              </div>
            )}
            <div className="mt-1 text-[10px] text-blue-700 font-medium truncate">
              Docente: {item.profesor_regular_nombre}
            </div>
          </div>
        );

      // 12. DISPONIBILIDAD PARA REEMPLAZO
      case 'DISPONIBILIDAD_REEMPLAZO':
        return (
          <div
            key={item.id}
            className="group relative rounded-xl p-2.5 bg-violet-50 hover:bg-violet-100/70 border border-violet-300 shadow-xs transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="inline-flex items-center gap-1 text-[9px] font-extrabold text-violet-900 bg-violet-200/90 px-1.5 py-0.5 rounded uppercase tracking-wider">
                Disponibilidad Reemplazo
              </span>
              {renderAccionesBloque(item)}
            </div>
            <h4 className="text-xs font-bold text-violet-950 mt-0.5">
              {item.titulo || 'Disponible para Cobertura de Licencias'}
            </h4>
            <div className="mt-1 text-[10px] text-violet-800 font-medium truncate">
              Docente: {item.profesor_regular_nombre}
            </div>
          </div>
        );

      // CLASE REGULAR
      default:
        return (
          <div
            key={item.id}
            className="group relative rounded-xl p-2.5 bg-white hover:bg-slate-50 border border-slate-200 shadow-xs hover:shadow transition-all"
          >
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="font-bold text-xs text-slate-800 truncate">
                {item.curso_nombre}
              </span>
              <div className="flex items-center gap-1">
                {renderBadgeNivel(item.curso_nivel as string)}
                {renderAccionesBloque(item)}
              </div>
            </div>
            <h4 className="text-xs font-semibold text-slate-900 leading-tight">
              {item.asignatura}
            </h4>
            {item.sala && (
              <div className="mt-1 inline-flex items-center gap-1 text-[9px] font-medium text-slate-700 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded">
                <span>Sala: {item.sala}</span>
              </div>
            )}
            <div className="mt-1.5 text-[10px] text-slate-600 flex items-center gap-1 truncate">
              <span className="truncate">{item.profesor_regular_nombre}</span>
            </div>
          </div>
        );
    }
  };

  return (
    <div className="w-full max-w-[98%] mx-auto p-3 md:p-5 space-y-4">
      {/* 1. BARRA SUPERIOR COMPACTA Y SELECTOR DE MODO DE VISTA */}
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 md:p-5 space-y-4">
        {/* Fila 1: Estado Escolar Amigable + 4 Controles Claros */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base md:text-lg font-extrabold text-slate-900 tracking-tight">
              Horario Semanal
            </h2>
            {data?.status && (
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded-full border ${
                  data.status === 'OPTIMAL'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : data.status === 'FEASIBLE'
                    ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {data.total_bloques_programados || 0} bloques ·{' '}
                  {data.status === 'OPTIMAL'
                    ? 'Horario óptimo'
                    : data.status === 'FEASIBLE'
                    ? 'Horario válido (0 topes)'
                    : data.status}
                </span>
              </span>
            )}
          </div>

          {/* Acciones Principales Limpias con Deshacer/Rehacer, Candados y Pre-chequeo */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Deshacer / Rehacer (Ctrl+Z / Ctrl+Y) */}
            <div data-tour="grilla-undo" className="inline-flex items-center rounded-xl border border-slate-200 bg-white overflow-hidden">
              <button
                type="button"
                onClick={handleDeshacer}
                disabled={undoStack.length === 0 || ejecutandoUndoRedo}
                className="px-2.5 py-2 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed border-r border-slate-200"
                title={
                  undoStack.length > 0
                    ? `Deshacer (Ctrl+Z): ${undoStack[undoStack.length - 1].etiqueta}`
                    : 'Deshacer (Ctrl+Z) — Sin movimientos recientes'
                }
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRehacer}
                disabled={redoStack.length === 0 || ejecutandoUndoRedo}
                className="px-2.5 py-2 text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                title={
                  redoStack.length > 0
                    ? `Rehacer (Ctrl+Y): ${redoStack[redoStack.length - 1].etiqueta}`
                    : 'Rehacer (Ctrl+Y)'
                }
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>

            {totalBloquesFijos > 0 && (
              <button
                type="button"
                onClick={() => setConfirmDesfijarTodos(true)}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-amber-900 bg-amber-50 hover:bg-amber-100 rounded-xl border border-amber-300 transition-all cursor-pointer"
                title="Hay bloques fijados con candado que el motor respetará al regenerar. Clic para quitar todos los candados."
              >
                <Lock className="w-3.5 h-3.5 text-amber-700" />
                <span>{totalBloquesFijos} fijado{totalBloquesFijos !== 1 ? 's' : ''}</span>
              </button>
            )}

            <button
              type="button"
              data-tour="grilla-prechequeo"
              onClick={() => setMostrarModalPrechequeo(true)}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-sky-800 bg-sky-50 hover:bg-sky-100 rounded-xl border border-sky-200 transition-all cursor-pointer"
              title="Revisar jornadas, disponibilidad docente, PIE, electivos y candados antes de generar"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Pre-chequeo</span>
            </button>

            <button
              onClick={handleDescargarExcel}
              disabled={descargandoExcel || !data?.horarios || data.horarios.length === 0}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 rounded-xl border border-emerald-200 transition-all cursor-pointer disabled:opacity-40"
              title="Descargar libro Excel oficial multi-pestaña (Cursos, Docentes, Sábana y Ley 20.903)"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>{descargandoExcel ? 'Generando...' : 'Exportar Excel'}</span>
            </button>

            {/* Menú Desplegable: Exportar PDF */}
            <div data-tour="grilla-pdf" className="relative">
              <button
                type="button"
                disabled={descargandoPdf || !data?.horarios || data.horarios.length === 0}
                onClick={() => {
                  setMenuPdf((prev) => !prev);
                  setMenuRegenerar(false);
                  setMenuHerramientas(false);
                }}
                className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-rose-800 bg-rose-50 hover:bg-rose-100 rounded-xl border border-rose-200 transition-all cursor-pointer disabled:opacity-40"
                title="Descargar PDF A4 horizontal listo para imprimir (1 hoja por curso o por docente)"
              >
                <FileDown className="w-4 h-4" />
                <span>{descargandoPdf ? 'PDF...' : 'PDF'}</span>
                {menuPdf ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {menuPdf && (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-40">
                  {modoVista === 'curso' && cursoFiltro !== 'todos' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleDescargarPdf('cursos', Number(cursoFiltro))}
                        className="w-full text-left px-3.5 py-2 hover:bg-rose-50 text-xs cursor-pointer"
                      >
                        <span className="font-bold text-rose-900 block">PDF Curso Actual (1 hoja)</span>
                        <span className="text-[11px] text-slate-500">Listo para imprimir y pegar en sala.</span>
                      </button>
                      <div className="my-1 border-t border-slate-100" />
                    </>
                  )}
                  {modoVista === 'docente' && profesorFiltro !== 'todos' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleDescargarPdf('docentes', Number(profesorFiltro))}
                        className="w-full text-left px-3.5 py-2 hover:bg-rose-50 text-xs cursor-pointer"
                      >
                        <span className="font-bold text-rose-900 block">PDF Docente Actual (1 hoja)</span>
                        <span className="text-[11px] text-slate-500">Con horas de aula, no lectivas y consejo.</span>
                      </button>
                      <div className="my-1 border-t border-slate-100" />
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDescargarPdf('cursos')}
                    className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-xs cursor-pointer"
                  >
                    <span className="font-bold text-slate-800 block">PDF Todos los Cursos</span>
                    <span className="text-[11px] text-slate-500">1 hoja A4 horizontal por cada curso.</span>
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => handleDescargarPdf('docentes')}
                    className="w-full text-left px-3.5 py-2 hover:bg-slate-50 text-xs cursor-pointer"
                  >
                    <span className="font-bold text-slate-800 block">PDF Todos los Docentes</span>
                    <span className="text-[11px] text-slate-500">1 hoja A4 horizontal por cada docente.</span>
                  </button>
                </div>
              )}
            </div>

            <button
              onClick={() => setMostrarModalImpresion(true)}
              disabled={!data?.horarios || data.horarios.length === 0}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-800 bg-white hover:bg-slate-100 rounded-xl border border-slate-200 transition-all cursor-pointer disabled:opacity-40"
              title="Centro de impresión selectiva por curso o docente"
            >
              <Printer className="w-4 h-4" />
              <span>Imprimir</span>
            </button>

            {/* Menú Desplegable: Regenerar */}
            {(onGenerarHorario || onGenerarHorarioProfundo) && (
              <div data-tour="grilla-regenerar" className="relative">
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={() => {
                    setMenuRegenerar((prev) => !prev);
                    setMenuHerramientas(false);
                  }}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-xs transition-all cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  <span>{isLoading ? 'Optimizando...' : 'Regenerar'}</span>
                  {menuRegenerar ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>

                {menuRegenerar && (
                  <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-40">
                    {(onGenerarHorarioProfundo || onGenerarHorario) && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuRegenerar(false);
                          handleGenerarConPrechequeo('profundo');
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer"
                      >
                        <Rocket className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold text-indigo-950 block">Optimización Profunda (60s)</span>
                          <span className="text-[11px] text-slate-500">Máxima compactación y mínimas ventanas.</span>
                        </div>
                      </button>
                    )}
                    {onGenerarHorario && (
                      <>
                        <div className="my-1 border-t border-slate-100" />
                        <button
                          type="button"
                          onClick={() => {
                            setMenuRegenerar(false);
                            handleGenerarConPrechequeo('rapido');
                          }}
                          className="w-full text-left px-3.5 py-2.5 hover:bg-slate-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer"
                        >
                          <Clock className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                          <div>
                            <span className="font-bold text-slate-800 block">Resolver Rápido (~35s)</span>
                            <span className="text-[11px] text-slate-500">Cálculo estándar para probar ajustes rápidos.</span>
                          </div>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Menú Desplegable: Herramientas Tácticas */}
            <div data-tour="grilla-herramientas" className="relative">
              <button
                type="button"
                onClick={() => {
                  setMenuHerramientas((prev) => !prev);
                  setMenuRegenerar(false);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-slate-700 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 transition-all cursor-pointer"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>Herramientas</span>
                {menuHerramientas ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {menuHerramientas && (
                <div className="absolute right-0 mt-2 w-72 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-40">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuHerramientas(false);
                      setMostrarModalPerfiles(true);
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <Save className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-indigo-900 block">Versiones y Perfiles</span>
                      <span className="text-[11px] text-slate-500">Guarda escenarios o restaura horarios anteriores.</span>
                    </div>
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuHerramientas(false);
                      setProfesorReemplazoId(profesorFiltro !== 'todos' ? Number(profesorFiltro) : null);
                      setMostrarModalReemplazo(true);
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-amber-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <Users className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-amber-900 block">Reemplazos / Licencias</span>
                      <span className="text-[11px] text-slate-500">Clona y adapta el horario de un docente con licencia.</span>
                    </div>
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuHerramientas(false);
                      setMostrarModalProfesoresLibres(true);
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-emerald-900 block">¿Quién está libre? (Reemplazo rápido)</span>
                      <span className="text-[11px] text-slate-500">Busca docentes libres o en no lectiva en cualquier bloque.</span>
                    </div>
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuHerramientas(false);
                      setMostrarModalSalas(true);
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-sky-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer"
                  >
                    <Building2 className="w-4 h-4 text-sky-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-sky-900 block">Salas y Espacios Compartidos</span>
                      <span className="text-[11px] text-slate-500">Evita choques en Gimnasio, Laboratorios y Enlaces.</span>
                    </div>
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    disabled={!data?.horarios || data.horarios.length === 0}
                    onClick={() => {
                      setMenuHerramientas(false);
                      handleConsolidarDiasLibres();
                    }}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50 text-xs transition-colors flex items-start gap-2.5 cursor-pointer disabled:opacity-40"
                  >
                    <CalendarRange className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-emerald-900 block">Consolidar Días Libres (Auto)</span>
                      <span className="text-[11px] text-slate-500">Reubica horas no lectivas aisladas para liberar días.</span>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Fila 2: Selector de Modo de Vista + Resumen en 1 Línea + Toggle Filtros Extra */}
        <div className="pt-3 border-t border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div data-tour="grilla-vistas" className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 gap-1 w-fit">
            <button
              type="button"
              onClick={() => cambiarModoVista('curso')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                modoVista === 'curso'
                  ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <School className="w-3.5 h-3.5" />
              <span>Por Curso</span>
            </button>
            <button
              type="button"
              onClick={() => cambiarModoVista('docente')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                modoVista === 'docente'
                  ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Por Docente</span>
            </button>
            <button
              type="button"
              onClick={() => cambiarModoVista('sala')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                modoVista === 'sala'
                  ? 'bg-white text-indigo-700 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Por Sala</span>
            </button>
            <button
              type="button"
              onClick={() => cambiarModoVista('general')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                modoVista === 'general'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Sábana General</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <div className="hidden xl:flex items-center gap-2 text-slate-500 bg-slate-50 px-3 py-1.5 rounded-xl border border-slate-200/80">
              <span><strong className="text-slate-800">{metricas.regulares}</strong> Reg.</span>
              <span>·</span>
              <span><strong className="text-purple-800">{metricas.coDocencia}</strong> Co-Doc</span>
              <span>·</span>
              <span><strong className="text-emerald-800">{metricas.ar}</strong> AR</span>
              <span>·</span>
              <span><strong className="text-indigo-800">{metricas.electivos}</strong> Elec.</span>
              <span>·</span>
              <span><strong className="text-amber-800">{metricas.noLectivas}</strong> Ley 20.903</span>
            </div>

            <button
              type="button"
              onClick={() => setMostrarFiltrosExtra((prev) => !prev)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer flex items-center gap-1.5 ${
                mostrarFiltrosExtra || diaFiltro !== 'todos' || jornadaFiltro !== 'todas'
                  ? 'bg-indigo-50 text-indigo-800 border-indigo-200'
                  : 'bg-white text-slate-600 hover:bg-slate-50 border-slate-200'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Día / Franja / Leyenda</span>
              {(diaFiltro !== 'todos' || jornadaFiltro !== 'todas') && (
                <span className="w-2 h-2 rounded-full bg-indigo-600" />
              )}
            </button>
          </div>
        </div>

        {/* Fila 3: Navegador Enfocado según el Modo Activo */}
        {modoVista === 'curso' && (
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-1.5">
              {cursosDisponibles.map((c) => {
                const activo = c.id.toString() === cursoFiltro;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCursoFiltro(c.id.toString())}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      activo
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    {c.nombre}
                  </button>
                );
              })}
            </div>

            {cursoActualObj && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200/80 text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={cursoActualIdx <= 0}
                    onClick={() => setCursoFiltro(cursosDisponibles[cursoActualIdx - 1].id.toString())}
                    className="p-1.5 bg-white hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg disabled:opacity-40 cursor-pointer"
                    title="Curso anterior"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="font-extrabold text-indigo-950 text-sm">
                    {cursoActualObj.nombre}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white text-indigo-700 border border-indigo-200 text-[10px] font-bold">
                    {cursoActualObj.nivel}
                  </span>
                  <button
                    type="button"
                    disabled={cursoActualIdx >= cursosDisponibles.length - 1}
                    onClick={() => setCursoFiltro(cursosDisponibles[cursoActualIdx + 1].id.toString())}
                    className="p-1.5 bg-white hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg disabled:opacity-40 cursor-pointer"
                    title="Siguiente curso"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-indigo-800/85 hidden lg:inline-flex items-center gap-1">
                    <GripVertical className="w-3.5 h-3.5" />
                    Arrastra cualquier clase para moverla o intercambiarla · Clic en celda vacía para asignar
                  </span>
                  <button
                    type="button"
                    onClick={() => handleImprimirCursos([cursoActualObj.id])}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg shadow-2xs transition-colors cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Imprimir {cursoActualObj.nombre}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {modoVista === 'sala' && (
          <div className="space-y-3 pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {salasDisponibles.map((s) => {
                  const activa = s.nombre === salaFiltro;
                  return (
                    <button
                      key={s.nombre}
                      type="button"
                      onClick={() => setSalaFiltro(s.nombre)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                        activa
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : s.esEspecial
                          ? 'bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      <span>{s.nombre}</span>
                      <span className={`text-[10px] px-1.5 rounded-full ${activa ? 'bg-white/20 text-white' : 'bg-white/80 text-slate-600'}`}>
                        {s.usos}
                      </span>
                      {s.choques > 0 && (
                        <span
                          className="text-[10px] px-1.5 rounded-full bg-rose-600 text-white font-extrabold"
                          title={`${s.choques} bloque(s) con más de 1 curso simultáneo`}
                        >
                          !{s.choques}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setMostrarModalSalas(true)}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-bold cursor-pointer"
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Configurar Salas Compartidas</span>
              </button>
            </div>

            {salaFiltro !== 'todos' && (() => {
              const sObj = salasDisponibles.find((x) => x.nombre === salaFiltro);
              if (!sObj) return null;
              return (
                <div className={`px-3.5 py-2 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  sObj.choques > 0
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-sky-50/70 border-sky-200 text-sky-950'
                }`}>
                  <div className="flex items-center gap-2 font-bold">
                    {sObj.choques > 0 ? <AlertTriangle className="w-4 h-4 text-rose-600" /> : <Building2 className="w-4 h-4 text-sky-600" />}
                    <span>{sObj.nombre}</span>
                    <span className="text-[11px] font-medium opacity-80">({sObj.usos} bloques semanales)</span>
                  </div>
                  <div className="text-[11px] font-semibold">
                    {sObj.choques > 0
                      ? `Atención: ${sObj.choques} horario(s) con más de un curso simultáneo en esta sala.`
                      : 'Sin choques de sala en toda la semana.'}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {modoVista === 'docente' && (
          <div className="pt-2 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative w-56">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Buscar docente..."
                  value={busquedaDocente}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBusquedaDocente(val);
                    const q = val.trim().toLowerCase();
                    if (q) {
                      const match = profesoresDisponibles.find((p) => p.nombre.toLowerCase().includes(q));
                      if (match) setProfesorFiltro(match.id.toString());
                    }
                  }}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl pl-8 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center gap-1.5 flex-1 min-w-[240px]">
                <button
                  type="button"
                  disabled={profActualIdx <= 0}
                  onClick={() => setProfesorFiltro(profesoresFiltradosBusqueda[profActualIdx - 1].id.toString())}
                  className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl disabled:opacity-40 cursor-pointer"
                  title="Docente anterior"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <select
                  value={profesorFiltro}
                  onChange={(e) => setProfesorFiltro(e.target.value)}
                  className="flex-1 text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {profesoresFiltradosBusqueda.map((p) => (
                    <option key={p.id} value={p.id.toString()}>
                      {p.nombre} {p.esPie ? '(PIE)' : ''}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={profActualIdx < 0 || profActualIdx >= profesoresFiltradosBusqueda.length - 1}
                  onClick={() => setProfesorFiltro(profesoresFiltradosBusqueda[profActualIdx + 1].id.toString())}
                  className="p-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl disabled:opacity-40 cursor-pointer"
                  title="Siguiente docente"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {profActualObj && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => handleImprimirProfesores([profActualObj.id])}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl shadow-2xs transition-colors cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Imprimir Docente</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfesorReemplazoId(profActualObj.id);
                    setMostrarModalReemplazo(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold rounded-xl transition-colors cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>Reemplazo Licencia</span>
                </button>
              </div>
            )}
          </div>
        )}

        {modoVista === 'general' && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-3 text-xs">
            <div className="flex items-center gap-2">
              <label className="font-bold text-slate-700">Nivel:</label>
              <select
                value={nivelFiltro}
                onChange={(e) => setNivelFiltro(e.target.value)}
                className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-slate-800 font-semibold"
              >
                <option value="todos">Todos los Niveles</option>
                <option value="Parvularia">Parvularia</option>
                <option value="Basica">Educación Básica</option>
                <option value="Media">Educación Media</option>
                <option value="EPJA">EPJA (Adultos)</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label className="font-bold text-slate-700">Actividad:</label>
              <select
                value={tipoActividadFiltro}
                onChange={(e) => setTipoActividadFiltro(e.target.value)}
                className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-slate-800 font-medium"
              >
                <option value="todos">Todas las Actividades</option>
                <option value="CLASE_REGULAR">Solo Clases Regulares</option>
                <option value="CO_DOCENCIA">Solo Co-Docencia PIE</option>
                <option value="AULA_RECURSOS">Solo Aula de Recursos (AR)</option>
                <option value="ELECTIVO">Solo Electivos (3°/4°)</option>
                <option value="TRABAJO_COLABORATIVO">Solo Colaborativo Dec. 170</option>
                <option value="LEY_20903">Solo Ley 20.903</option>
                <option value="TRABAJO_PEDAGOGICO">Solo Trabajo Pedagógico</option>
              </select>
            </div>

            <span className="text-[11px] text-slate-500 ml-auto">
              Vista global de toda la escuela · Usa <strong>Por Curso</strong> o <strong>Por Docente</strong> para revisión limpia.
            </span>
          </div>
        )}

        {/* Panel Colapsable: Día / Franja Horaria / Leyenda de Colores */}
        {mostrarFiltrosExtra && (
          <div className="pt-3 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs bg-slate-50/70 p-3 rounded-xl border border-slate-200/70">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-slate-600 text-[11px] uppercase mr-1">Día:</span>
                <button
                  onClick={() => setDiaFiltro('todos')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    diaFiltro === 'todos'
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
                  }`}
                >
                  Semana
                </button>
                {DIAS_SEMANA.map((d) => (
                  <button
                    key={d}
                    onClick={() => setDiaFiltro(d)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      diaFiltro === d
                        ? 'bg-indigo-600 text-white shadow-2xs font-bold'
                        : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-bold text-slate-600 text-[11px] uppercase mr-1">Franja:</span>
                <button
                  onClick={() => setJornadaFiltro('todas')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    jornadaFiltro === 'todas'
                      ? 'bg-slate-800 text-white shadow-2xs'
                      : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
                  }`}
                >
                  Todas
                </button>
                <button
                  onClick={() => setJornadaFiltro('manana')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    jornadaFiltro === 'manana'
                      ? 'bg-emerald-600 text-white font-bold shadow-2xs'
                      : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
                  }`}
                >
                  Mañana (1-6)
                </button>
                <button
                  onClick={() => setJornadaFiltro('tarde')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    jornadaFiltro === 'tarde'
                      ? 'bg-purple-600 text-white font-bold shadow-2xs'
                      : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
                  }`}
                >
                  Tarde (7-10)
                </button>
                <button
                  onClick={() => setJornadaFiltro('epja')}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    jornadaFiltro === 'epja'
                      ? 'bg-amber-600 text-white font-bold shadow-2xs'
                      : 'bg-white text-slate-700 hover:bg-slate-200 border border-slate-200'
                  }`}
                >
                  EPJA
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] px-1">
              <span className="font-bold text-slate-500 uppercase">Colores:</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-slate-300" />Regular</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-purple-500" />Co-docencia PIE</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />Aula Recursos</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-indigo-500" />Electivo 3°/4°</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-sky-500" />Colaborativo</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" />Ley 20.903</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-teal-500" />Trab. Pedagógico</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-pink-500" />Parvularia</span>
            </div>
          </div>
        )}
      </div>

      {/* Banner Activo de Drag & Drop */}
      {draggedItem && (
        <div className="px-4 py-2.5 rounded-xl bg-indigo-950 text-indigo-50 border border-indigo-700 shadow-lg flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <GripVertical className="w-4 h-4 text-indigo-300 shrink-0" />
            <span>
              Arrastrando <strong>{draggedItem.asignatura || draggedItem.titulo}</strong>
              {draggedItem.curso_nombre ? ` (${draggedItem.curso_nombre})` : ''}:
              <span className="ml-2 text-emerald-300 font-bold">Verde = Mover</span>
              <span className="mx-1.5 text-slate-400">·</span>
              <span className="text-sky-300 font-bold">Azul = Intercambiar</span>
              <span className="mx-1.5 text-slate-400">·</span>
              <span className="text-rose-300 font-bold">Rojo = Tope</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setDraggedItem(null);
              setDragOverCelda(null);
            }}
            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Estado Vacío Guiado si aún no hay horario generado */}
      {(!data?.horarios || data.horarios.length === 0) ? (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-200 flex items-center justify-center mx-auto">
            <CalendarDays className="w-7 h-7" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h3 className="text-base font-extrabold text-slate-900">Aún no hay un horario generado</h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Cuando termines de configurar tus cursos, docentes y cargas horarias, ejecuta el generador para visualizar aquí la grilla interactiva.
            </p>
          </div>
          {(onGenerarHorarioProfundo || onGenerarHorario) && (
            <button
              type="button"
              disabled={isLoading}
              onClick={onGenerarHorarioProfundo || onGenerarHorario}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold rounded-xl shadow-sm transition-all cursor-pointer disabled:opacity-50"
            >
              <Sparkles className="w-4 h-4" />
              <span>{isLoading ? 'Generando horario...' : 'Generar Primer Horario'}</span>
            </button>
          )}
        </div>
      ) : (
      /* Tabla Visual Matricial de Horarios */
      <div data-tour="grilla-tabla" className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left min-w-[950px]">
            {/* Días en Columnas */}
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="py-3 px-3 text-xs font-bold text-slate-500 uppercase tracking-wider w-44 bg-slate-100/70 border-r border-slate-200 text-center">
                  Bloque / Horario
                </th>
                {diasVisibles.map((dia) => (
                  <th
                    key={dia}
                    className="py-3 px-4 text-xs font-bold text-slate-700 uppercase tracking-wider text-center border-r last:border-r-0 border-slate-200"
                  >
                    {dia}
                  </th>
                ))}
              </tr>
            </thead>

            {/* Bloques en Filas con Recreos y Almuerzo Institucional */}
            <tbody className="divide-y divide-slate-200">
              {bloquesVisibles.map((bloque, index) => {
                const esBloque3 = bloque.startsWith('Bloque 3');
                const esBloque5 = bloque.startsWith('Bloque 5');
                const esBloque7 = bloque.startsWith('Bloque 7');
                const esConsejo = bloque === BLOQUE_CONSEJO_PROFESORES;
                const esConsejoParvularia = bloque === BLOQUE_CONSEJO_PARVULARIA;
                const esPrimerEpja = bloque.includes('Bloque 11 EPJA');

                return (
                  <React.Fragment key={bloque}>
                    {/* 1. PRIMER RECREO DE LA MAÑANA (09:30 - 09:50) */}
                    {esBloque3 && (
                      <tr className="bg-slate-100 border-y border-slate-300">
                        <td className="py-2 px-3 text-center bg-slate-200 border-r border-slate-300">
                          <span className="font-bold text-slate-900 text-xs block">09:30 - 09:50</span>
                          <span className="text-[10px] font-semibold text-slate-700 bg-white px-1.5 py-0.5 rounded border border-slate-300">20 MIN</span>
                        </td>
                        <td colSpan={diasVisibles.length} className="py-2 px-4 text-center">
                          <div className="flex items-center justify-center gap-2 text-xs font-bold text-slate-800 tracking-wide uppercase">
                            <span>Primer Recreo — Rutina, Hábitos y Pausa Pedagógica</span>
                            <span className="text-[10px] lowercase text-slate-600 bg-white px-2 py-0.5 rounded-full font-medium border border-slate-300">
                              recreo estudiantes y docentes
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* 2. SEGUNDO RECREO DE LA MAÑANA (11:20 - 11:40) */}
                    {esBloque5 && (
                      <tr className="bg-slate-100 border-y border-slate-300">
                        <td className="py-2 px-3 text-center bg-slate-200 border-r border-slate-300">
                          <span className="font-bold text-slate-900 text-xs block">11:20 - 11:40</span>
                          <span className="text-[10px] font-semibold text-slate-700 bg-white px-1.5 py-0.5 rounded border border-slate-300">20 MIN</span>
                        </td>
                        <td colSpan={diasVisibles.length} className="py-2 px-4 text-center">
                          <div className="flex items-center justify-center gap-2 text-xs font-bold text-slate-800 tracking-wide uppercase">
                            <span>Segundo Recreo — Recreo Libre, Juegos y Hábitos de Higiene</span>
                            <span className="text-[10px] lowercase text-slate-600 bg-white px-2 py-0.5 rounded-full font-medium border border-slate-300">
                              recreo general
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* 3. ALMUERZO INSTITUCIONAL Y CAMBIO DE JORNADA (13:10 - 13:55) */}
                    {esBloque7 && (
                      <tr className="bg-slate-200 border-y border-slate-300">
                        <td className="py-2.5 px-3 text-center bg-slate-300 border-r border-slate-300">
                          <span className="font-bold text-slate-900 text-xs block">13:10 - 13:55</span>
                          <span className="text-[10px] font-semibold text-slate-800 bg-white px-1.5 py-0.5 rounded border border-slate-300">45 MIN</span>
                        </td>
                        <td colSpan={diasVisibles.length} className="py-2.5 px-4 text-center">
                          <div className="flex flex-col sm:flex-row items-center justify-center gap-2 text-xs font-bold text-slate-900 tracking-wide uppercase">
                            <span>Almuerzo Institucional & Cambio de Jornada</span>
                            <span className="text-[10px] normal-case font-medium text-slate-700 bg-white px-2.5 py-0.5 rounded-full border border-slate-300">
                              Salida Kínder (Mañana 08:00 - 12:55) a Recepción Pre-Kínder (Tarde 12:55 - 15:55)
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* 4. CONSEJO TÉCNICO PARVULARIA (JUEVES 15:55 - 17:00) */}
                    {esConsejoParvularia && (
                      <tr className="bg-slate-900 text-white border-y border-slate-700">
                        <td className="py-2.5 px-3 text-center bg-rose-950 border-r border-rose-800">
                          <span className="font-extrabold text-rose-200 text-xs block">15:55 - 17:00</span>
                          <span className="text-[10px] font-bold text-amber-300 bg-rose-900/80 px-1.5 py-0.5 rounded">JUEVES</span>
                        </td>
                        <td
                          colSpan={diasVisibles.length}
                          className="py-2.5 px-4 text-xs font-bold uppercase tracking-wider text-center bg-slate-900 text-white"
                        >
                          <div className="flex items-center justify-center gap-2">
                            <span>Consejo Técnico Parvularia • Régimen Quincenal Alternado (Semana A: Kínder / Semana B: Pre-Kínder)</span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* 5. CONSEJO DE PROFESORES (MARTES 16:30 - 18:30) */}
                    {esConsejo && (
                      <tr className="bg-slate-900 text-white border-y border-slate-700">
                        <td className="py-2.5 px-3 text-center bg-indigo-950 border-r border-indigo-700">
                          <span className="font-extrabold text-indigo-200 text-xs block">16:30 - 18:30</span>
                          <span className="text-[10px] font-bold text-amber-300 bg-indigo-900/80 px-1.5 py-0.5 rounded">MARTES</span>
                        </td>
                        <td
                          colSpan={diasVisibles.length}
                          className="py-2.5 px-4 text-xs font-bold uppercase tracking-wider text-center bg-slate-900 text-white"
                        >
                          <div className="flex items-center justify-center gap-2">
                            <span>Consejo de Profesores • Bloque Institucional Inamovible (Solo Planta Docente)</span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* 6. DIVISOR VISUAL PARA JORNADA VESPERTINA EPJA */}
                    {esPrimerEpja && (
                      <tr className="bg-slate-800 text-amber-300 border-y-2 border-amber-400">
                        <td className="py-2.5 px-3 text-center bg-slate-900 border-r border-slate-700">
                          <span className="font-extrabold text-amber-300 text-xs block">17:00 - 21:50</span>
                          <span className="text-[10px] font-bold text-amber-400/80">VESPERTINO</span>
                        </td>
                        <td
                          colSpan={diasVisibles.length}
                          className="py-2.5 px-4 text-xs font-bold uppercase tracking-wider text-center bg-slate-950 text-slate-100"
                        >
                          <div className="flex items-center justify-center gap-2">
                            <span>Jornada Vespertina — EPJA (Educación de Personas Jóvenes y Adultas • Bloques de 90 min)</span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* RECREO INTERMEDIO EPJA (18:30 - 18:40) */}
                    {bloque.includes('Bloque 12 EPJA') && (
                      <tr className="bg-slate-100/90 text-slate-600 border-y border-slate-200">
                        <td className="py-1 px-3 text-center bg-slate-200/80 border-r border-slate-300">
                          <span className="text-[11px] font-bold text-slate-700">18:30 - 18:40</span>
                        </td>
                        <td
                          colSpan={diasVisibles.length}
                          className="py-1 px-4 text-[11px] font-semibold text-slate-500 uppercase tracking-wider text-center"
                        >
                          Recreo Intermedio (10 minutos)
                        </td>
                      </tr>
                    )}

                    {/* RECREO NOCTURNO EPJA (20:10 - 20:20) */}
                    {bloque.includes('Bloque 13 EPJA') && (
                      <tr className="bg-slate-100/90 text-slate-600 border-y border-slate-200">
                        <td className="py-1 px-3 text-center bg-slate-200/80 border-r border-slate-300">
                          <span className="text-[11px] font-bold text-slate-700">20:10 - 20:20</span>
                        </td>
                        <td
                          colSpan={diasVisibles.length}
                          className="py-1 px-4 text-[11px] font-semibold text-slate-500 uppercase tracking-wider text-center"
                        >
                          Recreo Nocturno (10 minutos)
                        </td>
                      </tr>
                    )}

                    <tr className={index % 2 === 0 ? 'bg-white' : 'bg-slate-50/30'}>
                      {/* Etiqueta del Bloque */}
                      <td className="py-3 px-3 text-xs font-medium text-slate-600 bg-slate-50/80 border-r border-slate-200 text-center align-middle whitespace-pre-line">
                        <span className="font-bold text-slate-800 block text-xs">
                          {bloque.split('(')[0].trim()}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {bloque.includes('(') ? `(${bloque.split('(')[1]}` : ''}
                        </span>
                      </td>

                      {/* Celdas para cada Día Visible con soporte Drag & Drop */}
                      {diasVisibles.map((dia) => {
                        const actividades = matrizHorario[dia]?.[bloque] || [];
                        const evalDrop = draggedItem ? evaluarDestinoDrag(draggedItem, dia, bloque) : null;
                        const estaEncima = dragOverCelda?.dia === dia && dragOverCelda?.bloque === bloque;

                        let claseDrop = '';
                        if (evalDrop) {
                          if (evalDrop.estado === 'libre') {
                            claseDrop = estaEncima
                              ? 'bg-emerald-100/90 ring-2 ring-inset ring-emerald-500'
                              : 'bg-emerald-50/50 ring-1 ring-inset ring-emerald-300/80';
                          } else if (evalDrop.estado === 'intercambio') {
                            claseDrop = estaEncima
                              ? 'bg-sky-100/90 ring-2 ring-inset ring-sky-500'
                              : 'bg-sky-50/50 ring-1 ring-inset ring-sky-300/80';
                          } else if (evalDrop.estado === 'conflicto') {
                            claseDrop = estaEncima
                              ? 'bg-rose-100/90 ring-2 ring-inset ring-rose-400'
                              : 'bg-rose-50/35';
                          }
                        }

                        return (
                          <td
                            key={dia}
                            onDragOver={(e) => {
                              if (!draggedItem) return;
                              e.preventDefault();
                              if (!estaEncima) setDragOverCelda({ dia, bloque });
                            }}
                            onDragLeave={() => {
                              if (estaEncima) setDragOverCelda(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              handleDropEnCelda(dia, bloque);
                            }}
                            title={evalDrop?.motivo}
                            className={`p-2 border-r last:border-r-0 border-slate-200 align-top min-w-[170px] min-h-28 transition-colors ${claseDrop}`}
                          >
                            {actividades.length === 0 ? (
                              <button
                                type="button"
                                onClick={() => handleAbrirModalAsignar(dia, bloque)}
                                className={`h-full min-h-[50px] w-full rounded-xl border border-dashed flex items-center justify-center p-2 text-[11px] font-medium transition cursor-pointer group ${
                                  evalDrop?.estado === 'libre'
                                    ? 'border-emerald-400 text-emerald-700 font-bold bg-emerald-50/60'
                                    : evalDrop?.estado === 'conflicto'
                                    ? 'border-rose-300 text-rose-500 bg-rose-50/40'
                                    : 'border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/50 text-slate-300 hover:text-indigo-600'
                                }`}
                                title={evalDrop?.motivo || `Asignar actividad o bloque manual en ${dia} ${bloque.split('(')[0].trim()}`}
                              >
                                {evalDrop?.estado === 'libre' ? (
                                  <span>Soltar aquí</span>
                                ) : evalDrop?.estado === 'conflicto' ? (
                                  <span>Tope</span>
                                ) : (
                                  <>
                                    <span className="hidden group-hover:inline font-bold">+ Asignar</span>
                                    <span className="group-hover:hidden">
                                      {(esConsejo && dia !== 'Martes') || (esConsejoParvularia && dia !== 'Jueves') ? '—' : 'Disponible'}
                                    </span>
                                  </>
                                )}
                              </button>
                            ) : (
                              <div className="space-y-2">
                                {actividades.map((item) => {
                                  const puedeArrastrar =
                                    modoVista !== 'general' &&
                                    item.tipo_actividad !== 'CONSEJO_PROFESORES' &&
                                    item.tipo_actividad !== 'CONSEJO_PARVULARIA' &&
                                    item.tipo_actividad !== 'ELECTIVO';
                                  return (
                                    <div
                                      key={item.id}
                                      draggable={puedeArrastrar}
                                      onDragStart={(e) => {
                                        if (!puedeArrastrar) return;
                                        setDraggedItem(item);
                                        e.dataTransfer.effectAllowed = 'move';
                                        e.dataTransfer.setData('text/plain', String(item.id));
                                      }}
                                      onDragEnd={() => {
                                        setDraggedItem(null);
                                        setDragOverCelda(null);
                                      }}
                                      className={`${
                                        puedeArrastrar ? 'cursor-grab active:cursor-grabbing' : ''
                                      } ${draggedItem?.id === item.id ? 'opacity-45 scale-[0.98] transition-all' : ''}`}
                                    >
                                      {renderTarjetaActividad(item)}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}


      {/* Modal Flotante: Centro de Impresión Oficial de Horarios */}
      {mostrarModalImpresion && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Encabezado del Modal */}
            <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-3">
                
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Centro de Impresión de Horarios
                  </h3>
                  <p className="text-xs text-slate-500">
                    Exporta o imprime en 1 hoja horizontal por curso o por docente
                  </p>
                </div>
              </div>
              <button
                onClick={() => setMostrarModalImpresion(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer text-sm font-bold"
              >
                ✕
              </button>
            </div>

            {/* Pestañas de Modo (Cursos vs Profesores) */}
            <div className="px-5 pt-4 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100">
              <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
                <button
                  onClick={() => {
                    setModoImpresion('curso');
                    setBusquedaImpresion('');
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    modoImpresion === 'curso'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Por Curso ({cursosDisponibles.length})
                </button>
                <button
                  onClick={() => {
                    setModoImpresion('profesor');
                    setBusquedaImpresion('');
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    modoImpresion === 'profesor'
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Por Docente ({profesoresDisponibles.length})
                </button>
              </div>

              {/* Botones de Acción Masiva */}
              <div className="flex flex-wrap items-center gap-2">
                {modoImpresion === 'curso' ? (
                  <>
                    <button
                      onClick={() => setCursosSeleccionadosImp(cursosDisponibles.map((c) => c.id))}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                    >
                      Marcar Todos
                    </button>
                    {cursosSeleccionadosImp.length > 0 && (
                      <button
                        onClick={() => setCursosSeleccionadosImp([])}
                        className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:text-rose-800 cursor-pointer"
                      >
                        Limpiar ({cursosSeleccionadosImp.length})
                      </button>
                    )}
                    <button
                      onClick={() => handleImprimirCursos(cursosSeleccionadosImp)}
                      disabled={cursosSeleccionadosImp.length === 0}
                      className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
                    >
                      Imprimir Marcados ({cursosSeleccionadosImp.length})
                    </button>
                    <button
                      onClick={() => handleImprimirCursos(cursosDisponibles.map((c) => c.id))}
                      disabled={cursosDisponibles.length === 0}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
                    >
                      Imprimir Todos
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      onClick={() => setProfesoresSeleccionadosImp(profesoresDisponibles.map((p) => p.id))}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                    >
                      Marcar Todos
                    </button>
                    {profesoresSeleccionadosImp.length > 0 && (
                      <button
                        onClick={() => setProfesoresSeleccionadosImp([])}
                        className="px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:text-rose-800 cursor-pointer"
                      >
                        Limpiar ({profesoresSeleccionadosImp.length})
                      </button>
                    )}
                    <button
                      onClick={() => handleImprimirProfesores(profesoresSeleccionadosImp)}
                      disabled={profesoresSeleccionadosImp.length === 0}
                      className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
                    >
                      Imprimir Marcados ({profesoresSeleccionadosImp.length})
                    </button>
                    <button
                      onClick={() => handleImprimirProfesores(profesoresDisponibles.map((p) => p.id))}
                      disabled={profesoresDisponibles.length === 0}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-bold rounded-lg shadow-xs transition-colors cursor-pointer"
                    >
                      Imprimir Todos
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Barra de Filtro de Búsqueda y Opciones */}
            <div className="px-5 py-3 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
              <input
                type="text"
                value={busquedaImpresion}
                onChange={(e) => setBusquedaImpresion(e.target.value)}
                placeholder={
                  modoImpresion === 'curso' ? 'Buscar curso (ej: 1° Básico, 2° Medio...)' : 'Buscar docente por nombre...'
                }
                className="text-xs bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-slate-800 w-72 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />

              {modoImpresion === 'profesor' && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer select-none bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-lg">
                  <input
                    type="checkbox"
                    checked={incluirDesgloseProf}
                    onChange={(e) => setIncluirDesgloseProf(e.target.checked)}
                    className="rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>Incluir desglose oficial de Carga Horaria (Ley 20.903)</span>
                </label>
              )}
            </div>

            {/* Listado con Scroll de Cursos o Docentes */}
            <div className="p-5 overflow-y-auto flex-1">
              {modoImpresion === 'curso' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                  {cursosDisponibles
                    .filter(
                      (c) =>
                        !busquedaImpresion.trim() ||
                        c.nombre.toLowerCase().includes(busquedaImpresion.toLowerCase()) ||
                        c.nivel.toLowerCase().includes(busquedaImpresion.toLowerCase())
                    )
                    .map((c) => {
                      const seleccionado = cursosSeleccionadosImp.includes(c.id);
                      return (
                        <div
                          key={c.id}
                          className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                            seleccionado
                              ? 'bg-indigo-50/80 border-indigo-300 shadow-2xs'
                              : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={seleccionado}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setCursosSeleccionadosImp((prev) => [...prev, c.id]);
                                } else {
                                  setCursosSeleccionadosImp((prev) => prev.filter((id) => id !== c.id));
                                }
                              }}
                              className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <div className="truncate">
                              <div className="text-xs font-bold text-slate-900 truncate">{c.nombre}</div>
                              <div className="text-[10px] text-slate-500">{c.nivel}</div>
                            </div>
                          </label>
                          <button
                            onClick={() => handleImprimirCursos([c.id])}
                            title={`Imprimir solo ${c.nombre}`}
                            className="ml-2 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors shrink-0 cursor-pointer"
                          >
                            Imprimir
                          </button>
                        </div>
                      );
                    })}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {profesoresDisponibles
                    .filter(
                      (p) =>
                        !busquedaImpresion.trim() ||
                        p.nombre.toLowerCase().includes(busquedaImpresion.toLowerCase())
                    )
                    .map((p) => {
                      const seleccionado = profesoresSeleccionadosImp.includes(p.id);
                      return (
                        <div
                          key={p.id}
                          className={`flex items-center justify-between p-2.5 rounded-xl border transition-all ${
                            seleccionado
                              ? 'bg-indigo-50/80 border-indigo-300 shadow-2xs'
                              : 'bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <label className="flex items-center gap-2.5 flex-1 min-w-0 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={seleccionado}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setProfesoresSeleccionadosImp((prev) => [...prev, p.id]);
                                } else {
                                  setProfesoresSeleccionadosImp((prev) => prev.filter((id) => id !== p.id));
                                }
                              }}
                              className="rounded text-indigo-600 focus:ring-indigo-500"
                            />
                            <div className="truncate">
                              <div className="text-xs font-bold text-slate-900 truncate">{p.nombre}</div>
                              <div className="text-[10px] text-slate-500">
                                {p.esPie ? 'Educador(a) PIE' : 'Docente Titular'}
                              </div>
                            </div>
                          </label>
                          <button
                            onClick={() => handleImprimirProfesores([p.id])}
                            title={`Imprimir solo el horario de ${p.nombre}`}
                            className="ml-2 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm transition-colors shrink-0 cursor-pointer"
                          >
                            Imprimir
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>

            {/* Pie del Modal */}
            <div className="p-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
              <span className="text-xs text-slate-500">
                {modoImpresion === 'curso'
                  ? `${cursosSeleccionadosImp.length} de ${cursosDisponibles.length} cursos marcados`
                  : `${profesoresSeleccionadosImp.length} de ${profesoresDisponibles.length} docentes marcados`}
              </span>
              <button
                onClick={() => setMostrarModalImpresion(false)}
                className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Gestión de Versiones y Perfiles de Horario */}
      <ModalPerfilesHorario
        isOpen={mostrarModalPerfiles}
        onClose={() => setMostrarModalPerfiles(false)}
        apiBaseUrl={apiBaseUrl}
        onPerfilActivado={async () => {
          if (onRecargar) {
            await onRecargar();
          }
        }}
      />

      {/* Modal para Asignar Actividad o Bloque Manual */}
      {modalAsignar.isOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">Asignar Actividad Manual al Horario</h3>
                <p className="text-xs text-slate-300">
                  {modalAsignar.dia} • {modalAsignar.bloque}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalAsignar({ isOpen: false, dia: 'Lunes', bloque: '' })}
                className="text-slate-400 hover:text-white text-lg p-1 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleGuardarBloqueManual} className="p-6 space-y-4 text-xs text-slate-700">
              {/* Docente */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-800">
                    Docente Responsable <span className="text-rose-500">*</span>
                  </label>
                  <span className="text-[10px] text-slate-500 font-medium">
                    🟢 Libre / 🔴 Ocupado en este bloque
                  </span>
                </div>
                <select
                  value={formAsignar.profesor_id}
                  onChange={(e) => setFormAsignar({ ...formAsignar, profesor_id: Number(e.target.value) })}
                  className={`w-full bg-slate-50 border rounded-xl px-3 py-2 text-xs font-semibold focus:ring-2 focus:ring-indigo-500 ${
                    formAsignar.profesor_id && docentesOcupadosEnBloque.has(formAsignar.profesor_id)
                      ? 'border-rose-400 bg-rose-50/40 text-rose-900'
                      : 'border-slate-300'
                  }`}
                  required
                >
                  <option value={0}>-- Selecciona Docente --</option>
                  {listaProfesoresParaAsignar.map((p) => {
                    const ocupado = docentesOcupadosEnBloque.get(p.id);
                    return (
                      <option key={p.id} value={p.id} className={ocupado ? 'text-rose-600 font-medium' : 'text-slate-800'}>
                        {ocupado ? `🔴 [OCUPADO: ${ocupado}]` : '🟢 [DISPONIBLE]'} {p.nombre} {p.esPie ? '(Docente PIE)' : ''}
                      </option>
                    );
                  })}
                </select>

                {/* Alerta de Conflicto Docente */}
                {formAsignar.profesor_id && docentesOcupadosEnBloque.has(formAsignar.profesor_id) && (
                  <div className="mt-2 p-2.5 bg-rose-50 border border-rose-300 rounded-xl text-rose-800 text-xs flex items-start gap-2 shadow-xs">
                    <span className="text-sm">⚠️</span>
                    <div className="space-y-0.5">
                      <p className="font-bold text-rose-900">Tope de Horario Docente Detectado:</p>
                      <p className="text-[11px] leading-tight text-rose-800">
                        Este docente ya tiene una clase asignada en este bloque:{' '}
                        <strong>{docentesOcupadosEnBloque.get(formAsignar.profesor_id)}</strong>.
                        Para evitar colisiones, selecciona un docente disponible o reubica la clase previa.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Tipo de Actividad */}
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Tipo de Actividad <span className="text-rose-500">*</span>
                </label>
                <select
                  value={formAsignar.tipo_actividad}
                  onChange={(e) => {
                    const tipo = e.target.value;
                    let tituloSugerido = 'Trabajo Pedagógico';
                    let salaSugerida = 'Sala de Profesores';
                    if (tipo === 'TURNO_PATIO') {
                      tituloSugerido = 'Turno de Patio y Vigilancia';
                      salaSugerida = 'Patio Central';
                    } else if (tipo === 'REFUERZO_PEDAGOGICO') {
                      tituloSugerido = 'Refuerzo Pedagógico';
                      salaSugerida = 'Sala de Clases';
                    } else if (tipo === 'DISPONIBILIDAD_REEMPLAZO') {
                      tituloSugerido = 'Disponibilidad para Reemplazos';
                      salaSugerida = 'Sala de Profesores';
                    } else if (tipo === 'CLASE_REGULAR') {
                      tituloSugerido = 'Clase / Taller';
                      salaSugerida = 'Sala de Clases';
                    } else if (tipo === 'LEY_20903') {
                      tituloSugerido = 'Horas No Lectivas Ley 20.903';
                      salaSugerida = 'Sala de Profesores';
                    } else if (tipo === 'ATENCION_APODERADOS') {
                      tituloSugerido = 'Atención de Apoderados';
                      salaSugerida = 'Oficina UTP';
                    } else if (tipo === 'REUNION_COORDINACION') {
                      tituloSugerido = 'Reunión de Coordinación';
                      salaSugerida = 'Sala de Profesores';
                    }
                    setFormAsignar({
                      ...formAsignar,
                      tipo_actividad: tipo,
                      titulo: tituloSugerido,
                      sala: salaSugerida,
                    });
                  }}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="TRABAJO_PEDAGOGICO">Trabajo Pedagógico</option>
                  <option value="TURNO_PATIO">Turno de Patio / Recreo</option>
                  <option value="REFUERZO_PEDAGOGICO">Refuerzo Pedagógico</option>
                  <option value="DISPONIBILIDAD_REEMPLAZO">Disponibilidad de Reemplazo</option>
                  <option value="CLASE_REGULAR">Clase Regular / Taller</option>
                  <option value="LEY_20903">Ley 20.903 (No Lectiva)</option>
                  <option value="ATENCION_APODERADOS">Atención de Apoderados</option>
                  <option value="REUNION_COORDINACION">Reunión de Coordinación</option>
                </select>
              </div>

              {/* Título de la actividad */}
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Título o Descripción de la Actividad <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={formAsignar.titulo}
                  onChange={(e) => setFormAsignar({ ...formAsignar, titulo: e.target.value })}
                  placeholder="Ej: Turno Patio Central, Refuerzo Matemática..."
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              {/* Curso (Opcional) y Sala */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    Curso Vinculado (Opcional)
                  </label>
                  <select
                    value={formAsignar.curso_id || ''}
                    onChange={(e) =>
                      setFormAsignar({
                        ...formAsignar,
                        curso_id: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    className={`w-full bg-slate-50 border rounded-xl px-3 py-2 text-xs font-medium focus:ring-2 focus:ring-indigo-500 ${
                      formAsignar.curso_id && cursosOcupadosEnBloque.has(formAsignar.curso_id)
                        ? 'border-rose-400 bg-rose-50/40 text-rose-900'
                        : 'border-slate-300'
                    }`}
                  >
                    <option value="">-- Sin Curso (Actividad Libre / Docente) --</option>
                    {cursosDisponibles.map((c) => {
                      const ocupado = cursosOcupadosEnBloque.get(c.id);
                      return (
                        <option key={c.id} value={c.id} className={ocupado ? 'text-rose-600 font-medium' : 'text-slate-800'}>
                          {ocupado ? `🔴 [OCUPADO: ${ocupado}]` : '🟢 [LIBRE]'} {c.nombre}
                        </option>
                      );
                    })}
                  </select>

                  {/* Alerta de Conflicto Curso */}
                  {formAsignar.curso_id && cursosOcupadosEnBloque.has(formAsignar.curso_id) && (
                    <div className="mt-2 p-2 bg-rose-50 border border-rose-300 rounded-lg text-rose-800 text-[11px] leading-tight">
                      <strong>Tope en el Curso:</strong> El curso ya tiene asignada la clase{' '}
                      <strong>{cursosOcupadosEnBloque.get(formAsignar.curso_id)}</strong>.
                    </div>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    Espacio / Sala
                  </label>
                  <input
                    type="text"
                    value={formAsignar.sala}
                    onChange={(e) => setFormAsignar({ ...formAsignar, sala: e.target.value })}
                    placeholder="Ej: Patio Central, CRA..."
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              {/* Botones de acción */}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalAsignar({ isOpen: false, dia: 'Lunes', bloque: '' })}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={
                    guardandoBloqueManual ||
                    Boolean(formAsignar.profesor_id && docentesOcupadosEnBloque.has(formAsignar.profesor_id)) ||
                    Boolean(formAsignar.curso_id && cursosOcupadosEnBloque.has(formAsignar.curso_id))
                  }
                  className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 transition shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {guardandoBloqueManual
                    ? 'Guardando...'
                    : (formAsignar.profesor_id && docentesOcupadosEnBloque.has(formAsignar.profesor_id)) ||
                      (formAsignar.curso_id && cursosOcupadosEnBloque.has(formAsignar.curso_id))
                    ? 'Bloqueado por Tope Horario'
                    : 'Guardar Bloque'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal para Mover o Intercambiar Bloque */}
      {modalMover.isOpen && modalMover.item && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-6 py-4 bg-indigo-950 text-white flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">Mover o Intercambiar Bloque</h3>
                <p className="text-xs text-indigo-200">
                  Reubica este bloque para consolidar jornadas o dejar días libres
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalMover({ isOpen: false, item: null, nuevoDia: 'Lunes', nuevoBloque: '' })}
                className="text-slate-400 hover:text-white text-lg p-1 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs text-slate-700">
              {/* Tarjeta Informativa del Bloque Actual */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                  Bloque Seleccionado
                </span>
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-900 text-sm">
                    {modalMover.item.asignatura || modalMover.item.titulo}
                  </h4>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-200 text-slate-800">
                    {modalMover.item.tipo_actividad}
                  </span>
                </div>
                <div className="text-slate-600 font-medium">
                  Docente:{' '}
                  <strong>
                    {modalMover.item.profesor_regular_nombre || modalMover.item.profesor_pie_nombre || 'Docente'}
                  </strong>
                  {modalMover.item.curso_nombre && <span> • Curso: <strong>{modalMover.item.curso_nombre}</strong></span>}
                </div>
                <div className="text-indigo-700 font-semibold text-[11px] pt-1">
                  📍 Posición Actual: {modalMover.item.dia} • {modalMover.item.bloque}
                </div>
              </div>

              {/* Selectores de Nuevo Día y Nuevo Bloque */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    Día de Destino
                  </label>
                  <select
                    value={modalMover.nuevoDia}
                    onChange={(e) => setModalMover({ ...modalMover, nuevoDia: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold focus:ring-2 focus:ring-indigo-500"
                  >
                    {DIAS_SEMANA.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-800 mb-1">
                    Bloque de Destino
                  </label>
                  <select
                    value={modalMover.nuevoBloque}
                    onChange={(e) => setModalMover({ ...modalMover, nuevoBloque: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold focus:ring-2 focus:ring-indigo-500"
                  >
                    {bloquesVisibles.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Diagnóstico en Tiempo Real */}
              {diagnosticoDestino && (
                <div className="space-y-2 pt-1">
                  {diagnosticoDestino.mismoBloque ? (
                    <div className="p-2.5 bg-slate-100 border border-slate-200 rounded-xl text-slate-600 text-xs">
                      ℹ️ Selecciona un día o bloque diferente para mover o intercambiar.
                    </div>
                  ) : diagnosticoDestino.hayTopeCurso ? (
                    <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl text-rose-800 text-xs flex items-start gap-2 shadow-xs">
                      <span className="text-sm">⚠️</span>
                      <div>
                        <span className="font-bold">Tope de Horario en el Curso:</span>
                        <p className="mt-0.5 text-[11px] leading-tight">
                          {diagnosticoDestino.detalleTopeCurso}
                        </p>
                      </div>
                    </div>
                  ) : diagnosticoDestino.esIntercambioPosible ? (
                    <div className="p-3 bg-indigo-50 border border-indigo-300 rounded-xl text-indigo-950 text-xs flex items-start gap-2 shadow-xs">
                      <span className="text-sm">🔄</span>
                      <div>
                        <span className="font-bold">Intercambio de Bloques del Mismo Docente:</span>
                        <p className="mt-0.5 text-[11px] leading-tight text-indigo-900">
                          En ese bloque, el docente ya tiene:{' '}
                          <strong>
                            {diagnosticoDestino.itemEnDestinoMismoProf?.titulo ||
                              diagnosticoDestino.itemEnDestinoMismoProf?.asignatura}{' '}
                            ({diagnosticoDestino.itemEnDestinoMismoProf?.curso_nombre || 'Actividad'})
                          </strong>
                          . Al confirmar, ambos bloques <strong>intercambiarán posiciones</strong> limpiamente.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-950 text-xs flex items-start gap-2 shadow-xs">
                      <span className="text-sm">🟢</span>
                      <div>
                        <span className="font-bold">Bloque de Destino Disponible:</span>
                        <p className="mt-0.5 text-[11px] leading-tight text-emerald-900">
                          El docente y el curso están 100% libres en este bloque.
                        </p>
                        {diagnosticoDestino.dejaDiaOrigenLibre && (
                          <div className="mt-1.5 p-1.5 bg-emerald-100/80 rounded-lg text-emerald-950 font-bold flex items-center gap-1.5">
                            <span>🎉</span>
                            <span>
                              ¡Beneficio Docente! Al mover este bloque fuera de {modalMover.item.dia}, el docente quedará con el día <strong>{modalMover.item.dia} 100% LIBRE</strong>.
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Botones de acción */}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setModalMover({ isOpen: false, item: null, nuevoDia: 'Lunes', nuevoBloque: '' })}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
                >
                  Cancelar
                </button>

                {diagnosticoDestino?.esIntercambioPosible ? (
                  <button
                    type="button"
                    onClick={() => handleEjecutarIntercambio(diagnosticoDestino.itemEnDestinoMismoProf!.id)}
                    disabled={ejecutandoMovimiento}
                    className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 transition shadow-sm cursor-pointer disabled:opacity-50"
                  >
                    {ejecutandoMovimiento ? 'Intercambiando...' : 'Intercambiar Bloques 🔄'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleEjecutarMoverBloque}
                    disabled={
                      ejecutandoMovimiento ||
                      Boolean(diagnosticoDestino?.mismoBloque) ||
                      Boolean(diagnosticoDestino?.hayTopeCurso)
                    }
                    className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 transition shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {ejecutandoMovimiento ? 'Moviendo...' : 'Mover Bloque ↔'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal para Gestionar / Deshacer / Reacomodar o Eliminar Bloque */}
      {modalGestionarQuitar.isOpen && modalGestionarQuitar.item && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <span className="text-xl">⚙️</span>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Gestionar Bloque del Horario
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Opciones para quitar, reacomodar o deshacer movimiento
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalGestionarQuitar({ isOpen: false, item: null })}
                className="text-slate-400 hover:text-slate-600 font-bold text-lg p-1"
              >
                ✕
              </button>
            </div>

            {/* Ficha del bloque */}
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <strong className="text-slate-900 text-sm">
                  {modalGestionarQuitar.item.asignatura || modalGestionarQuitar.item.titulo}
                </strong>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">
                  {modalGestionarQuitar.item.tipo_actividad}
                </span>
              </div>
              <div className="text-slate-600 text-[11px] flex flex-wrap gap-2">
                <span>👤 {modalGestionarQuitar.item.profesor_regular_nombre || modalGestionarQuitar.item.profesor_pie_nombre || 'Docente'}</span>
                {modalGestionarQuitar.item.curso_nombre && <span>• 🎓 {modalGestionarQuitar.item.curso_nombre}</span>}
              </div>
              <div className="text-slate-700 text-[11px] font-medium pt-1 border-t border-slate-200/60 flex items-center justify-between">
                <span>📍 Posición actual: <strong>{modalGestionarQuitar.item.dia} • {modalGestionarQuitar.item.bloque}</strong></span>
              </div>
            </div>

            {/* Si fue movido: aviso de posición anterior */}
            {modalGestionarQuitar.item.posicion_anterior_dia && (
              <div className="p-3 bg-amber-50 border border-amber-300 rounded-xl text-amber-950 text-xs flex items-start gap-2.5 shadow-2xs">
                <span className="text-base">↩️</span>
                <div>
                  <strong className="font-bold">Este bloque fue movido previamente:</strong>
                  <p className="text-[11px] text-amber-900 mt-0.5">
                    Estaba asignado en <strong>{modalGestionarQuitar.item.posicion_anterior_dia} ({modalGestionarQuitar.item.posicion_anterior_bloque ? modalGestionarQuitar.item.posicion_anterior_bloque.split('(')[0].trim() : ''})</strong>.
                    Puedes restaurarlo a esa posición con un solo clic.
                  </p>
                </div>
              </div>
            )}

            {/* Si es una clase curricular: advertencia */}
            {(modalGestionarQuitar.item.carga_academica_id || ['CLASE_REGULAR', 'ELECTIVO', 'CO_DOCENCIA', 'AULA_RECURSOS'].includes(modalGestionarQuitar.item.tipo_actividad)) && (
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-blue-950 text-xs flex items-start gap-2.5 shadow-2xs">
                <span className="text-base">📚</span>
                <div>
                  <strong className="font-bold">Clase del Plan Curricular Oficial:</strong>
                  <p className="text-[11px] text-blue-900 mt-0.5">
                    Este bloque cuenta para el total de horas pedagógicas del curso. Si se elimina definitivamente, el curso quedará con un déficit horario. Te recomendamos <strong>reacomodarlo</strong> o <strong>revertirlo</strong>.
                  </p>
                </div>
              </div>
            )}

            {/* Opciones de Acción */}
            <div className="space-y-2 pt-1">
              {/* Opción 1: Revertir si fue movido */}
              {modalGestionarQuitar.item.posicion_anterior_dia && (
                <button
                  type="button"
                  disabled={ejecutandoAccionBloque}
                  onClick={() => handleRevertirBloque(modalGestionarQuitar.item!)}
                  className="w-full text-left p-3 rounded-xl border border-amber-300 bg-amber-50/70 hover:bg-amber-100/80 transition flex items-center justify-between group cursor-pointer disabled:opacity-50"
                >
                  <div className="space-y-0.5">
                    <span className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                      <span>↩️</span> Deshacer movimiento y volver a posición previa
                    </span>
                    <p className="text-[11px] text-amber-800">
                      Regresar a <strong>{modalGestionarQuitar.item.posicion_anterior_dia} {modalGestionarQuitar.item.posicion_anterior_bloque ? modalGestionarQuitar.item.posicion_anterior_bloque.split('(')[0].trim() : ''}</strong>
                    </p>
                  </div>
                  <span className="text-xs font-bold text-amber-900 group-hover:translate-x-0.5 transition-transform">→</span>
                </button>
              )}

              {/* Opción 2: Reacomodar automáticamente */}
              <button
                type="button"
                disabled={ejecutandoAccionBloque}
                onClick={() => handleReacomodarBloque(modalGestionarQuitar.item!)}
                className="w-full text-left p-3 rounded-xl border border-indigo-200 bg-indigo-50/60 hover:bg-indigo-100/70 transition flex items-center justify-between group cursor-pointer disabled:opacity-50"
              >
                <div className="space-y-0.5">
                  <span className="text-xs font-black text-indigo-950 flex items-center gap-1.5">
                    <span>🔄</span> Reacomodar en otro bloque libre disponible
                  </span>
                  <p className="text-[11px] text-indigo-700">
                    El sistema buscará automáticamente el mejor casillero libre de la semana sin choques
                  </p>
                </div>
                <span className="text-xs font-bold text-indigo-900 group-hover:translate-x-0.5 transition-transform">→</span>
              </button>

              {/* Opción 3: Eliminar definitivamente */}
              <button
                type="button"
                disabled={ejecutandoAccionBloque}
                onClick={() => setConfirmEliminarBloque(modalGestionarQuitar.item)}
                className="w-full text-left p-3 rounded-xl border border-rose-200 bg-rose-50/50 hover:bg-rose-100/70 transition flex items-center justify-between group cursor-pointer disabled:opacity-50"
              >
                <div className="space-y-0.5">
                  <span className="text-xs font-black text-rose-900 flex items-center gap-1.5">
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Eliminar definitivamente del horario</span>
                  </span>
                  <p className="text-[11px] text-rose-700">
                    Borra este bloque por completo (no recomendado para asignaturas curriculares)
                  </p>
                </div>
                <span className="text-xs font-bold text-rose-800 group-hover:translate-x-0.5 transition-transform">→</span>
              </button>
            </div>

            {/* Footer */}
            <div className="pt-2 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setModalGestionarQuitar({ isOpen: false, item: null })}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal para Clonar Horario a Reemplazante por Licencia Médica */}
      {mostrarModalReemplazo && (
        <ModalClonarReemplazo
          isOpen={mostrarModalReemplazo}
          onClose={() => setMostrarModalReemplazo(false)}
          apiBaseUrl={apiBaseUrl}
          profesorPreseleccionadoId={profesorReemplazoId}
          horarios={data?.horarios || []}
          onReemplazoCreado={async () => {
            if (onRecargar) {
              await onRecargar();
            }
          }}
        />
      )}
      {/* Modal Buscador de Docentes Libres (Reemplazo Rápido) */}
      <ModalProfesoresLibres
        isOpen={mostrarModalProfesoresLibres}
        onClose={() => setMostrarModalProfesoresLibres(false)}
        apiBaseUrl={apiBaseUrl}
      />

      {/* Modal Configuración de Salas Compartidas */}
      <ModalSalasCompartidas
        isOpen={mostrarModalSalas}
        onClose={() => setMostrarModalSalas(false)}
        apiBaseUrl={apiBaseUrl}
      />

      {/* Modal Pre-chequeo Inteligente de Factibilidad */}
      <ModalPrechequeo
        isOpen={mostrarModalPrechequeo}
        onClose={() => setMostrarModalPrechequeo(false)}
        apiBaseUrl={apiBaseUrl}
        onNavegarSeccion={onNavegarSeccion}
        onGenerarDespues={onGenerarHorarioProfundo || onGenerarHorario}
        onRecargar={onRecargar}
      />

      {/* Modal Propio de Confirmación para Desfijar Todos los Candados */}
      <ConfirmModal
        isOpen={confirmDesfijarTodos}
        titulo="Quitar todos los candados"
        mensaje={`¿Deseas quitar el candado a los ${totalBloquesFijos} bloque(s) fijado(s)? Al regenerar el horario, el motor volverá a tener libertad para moverlos.`}
        textoConfirmar="Sí, desfijar todos"
        variante="warning"
        cargando={ejecutandoMovimiento}
        onCancel={() => setConfirmDesfijarTodos(false)}
        onConfirm={async () => {
          setConfirmDesfijarTodos(false);
          await handleDesfijarTodos();
        }}
      />

      {/* Modal Propio de Confirmación para Eliminar Bloque */}
      <ConfirmModal
        isOpen={Boolean(confirmEliminarBloque)}
        titulo="Eliminar bloque del horario"
        mensaje={`¿Seguro que deseas eliminar definitivamente "${confirmEliminarBloque?.asignatura || confirmEliminarBloque?.titulo || 'este bloque'}" del horario? Esta acción no se recomienda para asignaturas curriculares.`}
        textoConfirmar="Sí, eliminar bloque"
        variante="danger"
        cargando={ejecutandoAccionBloque}
        onCancel={() => setConfirmEliminarBloque(null)}
        onConfirm={async () => {
          const objetivo = confirmEliminarBloque;
          setConfirmEliminarBloque(null);
          if (objetivo) {
            await handleEliminarDefinitivo(objetivo);
          }
        }}
      />
    </div>
  );
};

export default HorarioGrid;
