'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';
import {
  Profesor,
  Curso,
  Materia,
  CargaAcademica,
  GrupoColaborativo,
  BandaElectiva,
  NivelCurso,
  TipoProfesor,
  ResumenEstadisticas,
  MINUTOS_POR_BLOQUE,
  formatearBloquesACronologico,
  formatearMinutos,
} from '../types/horario';
import {
  Pencil,
  Trash2,
  Check,
  X,
} from 'lucide-react';
import { ModalClonarReemplazo } from './ModalClonarReemplazo';
import { SelectorDisponibilidad } from './SelectorDisponibilidad';
import ConfirmModal from './ConfirmModal';

export type PasoFlujo = 'cursos' | 'materias' | 'profesores' | 'cargas' | 'especiales' | 'generar';

export interface ResumenConfigSidebar {
  cursos: number;
  materias: number;
  profesores: number;
  profsSobreasignados: number;
  cargas: number;
  especiales: number;
}

interface DashboardGestionProps {
  apiBaseUrl?: string;
  onGenerarHorarioYVer: () => void;
  onGenerarHorarioProfundo?: () => void;
  onAutoConfigurarTodo?: () => void;
  onSeedDemo: () => Promise<void>;
  onAbrirModoPlanilla?: () => void;
  seccionActiva?: PasoFlujo;
  onCambiarSeccion?: (paso: PasoFlujo) => void;
  modoShell?: boolean;
  onResumenCambio?: (resumen: ResumenConfigSidebar) => void;
  isLoading?: boolean;
  syncVersion?: number;
}

export const DashboardGestion: React.FC<DashboardGestionProps> = ({
  apiBaseUrl = '/api-backend',
  onGenerarHorarioYVer,
  onGenerarHorarioProfundo,
  onAutoConfigurarTodo,
  onSeedDemo,
  onAbrirModoPlanilla,
  seccionActiva,
  onCambiarSeccion,
  modoShell = false,
  onResumenCambio,
  isLoading = false,
  syncVersion = 0,
}) => {
  const yaCargoRef = useRef<boolean>(false);
  const [tabInterna, setTabInterna] = useState<PasoFlujo>('cursos');
  const tabActiva: PasoFlujo = seccionActiva ?? tabInterna;
  const [subEspecial, setSubEspecial] = useState<'electivos' | 'colaborativo'>('electivos');
  const [modoGeneracion, setModoGeneracion] = useState<'rapido' | 'profundo'>('profundo');
  const [mostrarUtilidades, setMostrarUtilidades] = useState<boolean>(false);
  const [mostrarAvanzadoProf, setMostrarAvanzadoProf] = useState<boolean>(false);

  // Modal propio de confirmación (reemplaza window.confirm)
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    titulo: string;
    mensaje: string;
    textoConfirmar: string;
    variante: 'danger' | 'warning' | 'info';
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [ejecutandoConfirm, setEjecutandoConfirm] = useState<boolean>(false);

  // Edición inline de Cursos (Paso 1)
  const [editandoCursoId, setEditandoCursoId] = useState<number | null>(null);
  const [editCursoForm, setEditCursoForm] = useState<{
    nombre: string;
    nivel: NivelCurso;
    jornada: 'MAÑANA' | 'TARDE' | 'COMPLETA' | 'VESPERTINA';
  } | null>(null);
  const [guardandoCursoEdit, setGuardandoCursoEdit] = useState<boolean>(false);

  // Edición inline de Cargas Horarias (Paso 4)
  const [editandoCargaId, setEditandoCargaId] = useState<number | null>(null);
  const [editCargaForm, setEditCargaForm] = useState<{
    curso_id: number;
    asignatura: string;
    profesor_regular_id: number;
    profesor_pie_id: number | null;
    bloques_totales: number;
    bloques_co_docencia: number;
    bloques_aula_recursos: number;
  } | null>(null);
  const [guardandoCargaEdit, setGuardandoCargaEdit] = useState<boolean>(false);

  // Listados de datos
  const [materias, setMaterias] = useState<Materia[]>([]);
  const [cursos, setCursos] = useState<Curso[]>([]);
  const [profesores, setProfesores] = useState<Profesor[]>([]);
  const [cargas, setCargas] = useState<CargaAcademica[]>([]);
  const [bandas, setBandas] = useState<BandaElectiva[]>([]);
  const [grupos, setGrupos] = useState<GrupoColaborativo[]>([]);
  const [stats, setStats] = useState<ResumenEstadisticas | null>(null);

  // Estados de carga y alertas
  const [cargandoDatos, setCargandoDatos] = useState<boolean>(false);
  const [autoconfigurando, setAutoconfigurando] = useState<boolean>(false);
  const [alerta, setAlerta] = useState<{ tipo: 'exito' | 'error'; mensaje: string } | null>(null);

  // Estado para gestión de reemplazos / licencias médicas
  const [mostrarModalReemplazo, setMostrarModalReemplazo] = useState<boolean>(false);
  const [profesorReemplazoId, setProfesorReemplazoId] = useState<number | null>(null);

  const handleAbrirReemplazo = (profId: number) => {
    setProfesorReemplazoId(profId);
    setMostrarModalReemplazo(true);
  };

  // Disparar notificación con react-hot-toast cada vez que se genera una alerta
  useEffect(() => {
    if (!alerta) return;
    if (alerta.tipo === 'exito') {
      toast.success(alerta.mensaje);
    } else {
      toast.error(alerta.mensaje);
    }
  }, [alerta]);

  // --- FORMULARIOS ---
  // 1. Materia
  const [nuevaMateriaNombre, setNuevaMateriaNombre] = useState<string>('');
  const [nuevaMateriaArea, setNuevaMateriaArea] = useState<string>('General');

  // 2. Curso
  const [nuevoCursoNombre, setNuevoCursoNombre] = useState<string>('');
  const [nuevoCursoNivel, setNuevoCursoNivel] = useState<NivelCurso>('Basica');
  const [nuevoCursoJornada, setNuevoCursoJornada] = useState<'MAÑANA' | 'TARDE' | 'COMPLETA' | 'VESPERTINA'>('COMPLETA');

  // 3. Profesor y Desglose Contractual
  const [nuevoProfNombre, setNuevoProfNombre] = useState<string>('');
  const [nuevoProfTipo, setNuevoProfTipo] = useState<TipoProfesor>('Regular');
  const [nuevoProfJornada, setNuevoProfJornada] = useState<'COMPLETA' | 'MAÑANA' | 'TARDE' | 'VESPERTINA'>('COMPLETA');
  const [nuevoProfBloquesNoDisp, setNuevoProfBloquesNoDisp] = useState<string>('');
  const [nuevoProfBeneficioEpja, setNuevoProfBeneficioEpja] = useState<boolean>(false);
  const [nuevoProfAsisteConsejo, setNuevoProfAsisteConsejo] = useState<boolean>(true);
  const [nuevoProfHoras, setNuevoProfHoras] = useState<number>(38);
  const [nuevoProfLey, setNuevoProfLey] = useState<number>(4);
  const [nuevoProfCoord, setNuevoProfCoord] = useState<number>(2);
  const [nuevoProfApod, setNuevoProfApod] = useState<number>(1);
  const [nuevoProfTrabPed, setNuevoProfTrabPed] = useState<number>(2);

  // Estado para editar el desglose de un docente ya creado directamente en su ficha (en Horas y Minutos exactos)
  const [editandoProfId, setEditandoProfId] = useState<number | null>(null);
  const [editProfForm, setEditProfForm] = useState<{
    nombre: string;
    tipo: TipoProfesor;
    jornada_laboral: 'COMPLETA' | 'MAÑANA' | 'TARDE' | 'VESPERTINA';
    bloques_no_disponibles: string;
    beneficio_epja_ingreso_tardio: boolean;
    asiste_consejo_profesores: boolean;
    horas_contrato: number;
    minutos_lectivos_manual: number | null;
    minutos_ley_20903: number;
    minutos_coordinacion: number;
    minutos_reunion_pie: number;
    minutos_trabajo_pedagogico: number;
    minutos_colaborativo_pie: number;
    minutos_recreo: number;
  } | null>(null);
  const [guardandoProfEdit, setGuardandoProfEdit] = useState<boolean>(false);

  // 4. Carga Académica (Desglosada)
  const [cargaCursoId, setCargaCursoId] = useState<string>('');
  const [cargaMateriaId, setCargaMateriaId] = useState<string>('');
  const [cargaAsignaturaManual, setCargaAsignaturaManual] = useState<string>('');
  const [modoManualAsignatura, setModoManualAsignatura] = useState<boolean>(false);
  const [cargaBloquesTotales, setCargaBloquesTotales] = useState<number>(6);
  const [cargaProfRegularId, setCargaProfRegularId] = useState<string>('');
  const [tieneApoyoPie, setTieneApoyoPie] = useState<boolean>(false);
  const [cargaProfPieId, setCargaProfPieId] = useState<string>('');
  const [cargaBloquesCoDocencia, setCargaBloquesCoDocencia] = useState<number>(2);
  const [cargaBloquesAR, setCargaBloquesAR] = useState<number>(1);

  // 5. Banda Electiva (3° y 4° Medio)
  const [editandoBandaId, setEditandoBandaId] = useState<number | null>(null);
  const [bandaNombre, setBandaNombre] = useState<string>('Banda Electivo 1 (3° y 4° Medio)');

  // 2b. Edición inline de Asignaturas (Catálogo)
  const [editandoMateriaId, setEditandoMateriaId] = useState<number | null>(null);
  const [editMateriaNombre, setEditMateriaNombre] = useState<string>('');
  const [editMateriaArea, setEditMateriaArea] = useState<string>('General');
  const [bandaBloques, setBandaBloques] = useState<number>(6);
  const [bandaBloquesPorDia, setBandaBloquesPorDia] = useState<2 | 3>(2);
  const [bandaPreferencia, setBandaPreferencia] = useState<'PRIMERA_HORA' | 'ULTIMA_HORA' | 'LIBRE'>('PRIMERA_HORA');
  const [bandaCursosIds, setBandaCursosIds] = useState<number[]>([]);
  const [bandaItems, setBandaItems] = useState<Array<{ profesor_id: number; asignatura: string; sala?: string }>>([
    { profesor_id: 0, asignatura: '', sala: '' },
    { profesor_id: 0, asignatura: '', sala: '' },
  ]);

  // 6. Grupo Colaborativo (Decreto 170)
  const [grupoNombre, setGrupoNombre] = useState<string>('Equipo Colaborativo Docente y PIE');
  const [grupoBloques, setGrupoBloques] = useState<number>(2);
  const [grupoSala, setGrupoSala] = useState<string>('Sala de Profesores');
  const [grupoProfesoresIds, setGrupoProfesoresIds] = useState<number[]>([]);
  const [editandoGrupoId, setEditandoGrupoId] = useState<number | null>(null);

  // --- ESTADOS DE FILTROS Y ORDENAMIENTO DEL PANEL DE GESTIÓN ---
  const [busquedaCargas, setBusquedaCargas] = useState<string>('');
  const [filtroCargaCursoId, setFiltroCargaCursoId] = useState<string>('');
  const [filtroCargaProfId, setFiltroCargaProfId] = useState<string>('');
  const [filtroCargaPie, setFiltroCargaPie] = useState<'TODOS' | 'CON_PIE' | 'SIN_PIE'>('TODOS');
  const [ordenCargas, setOrdenCargas] = useState<
    'curso_asc' | 'asignatura_asc' | 'profesor_asc' | 'horas_desc' | 'horas_asc'
  >('curso_asc');

  const [busquedaProfs, setBusquedaProfs] = useState<string>('');
  const [filtroProfTipo, setFiltroProfTipo] = useState<'TODOS' | 'Regular' | 'PIE'>('TODOS');
  const [filtroProfEstado, setFiltroProfEstado] = useState<
    'TODOS' | 'EQUILIBRADO' | 'POR_ASIGNAR' | 'SOBREASIGNADO'
  >('TODOS');
  const [ordenProfs, setOrdenProfs] = useState<
    'nombre_asc' | 'nombre_desc' | 'contrato_desc' | 'asignadas_desc' | 'aula_desc' | 'diferencia_desc'
  >('nombre_asc');

  const [busquedaCursos, setBusquedaCursos] = useState<string>('');
  const [filtroNivelCurso, setFiltroNivelCurso] = useState<string>('TODOS');
  const [ordenCursos, setOrdenCursos] = useState<'escolar_asc' | 'nombre_asc'>('escolar_asc');

  const [busquedaMaterias, setBusquedaMaterias] = useState<string>('');
  const [filtroAreaMateria, setFiltroAreaMateria] = useState<string>('TODAS');
  const [ordenMaterias, setOrdenMaterias] = useState<'nombre_asc' | 'nombre_desc' | 'area_asc'>('nombre_asc');

  const getOrdenEscolar = (nombreCurso?: string): number => {
    const n = (nombreCurso || '').toLowerCase();
    if (n.includes('pre')) return 1;
    if (n.includes('kínder') || n.includes('kinder')) return 2;
    const matchNum = n.match(/(\d+)/);
    const grado = matchNum ? parseInt(matchNum[1], 10) : 99;
    if (n.includes('básic') || n.includes('basic')) return 10 + grado;
    if (n.includes('medi')) return 30 + grado;
    return 100 + grado;
  };

  const cargasFiltradas = cargas
    .filter((cg) => {
      if (filtroCargaCursoId && String(cg.curso_id) !== filtroCargaCursoId) return false;
      if (
        filtroCargaProfId &&
        String(cg.profesor_regular_id) !== filtroCargaProfId &&
        String(cg.profesor_pie_id || '') !== filtroCargaProfId
      ) {
        return false;
      }
      if (
        filtroCargaPie === 'CON_PIE' &&
        !cg.profesor_pie_id &&
        !(cg.bloques_co_docencia > 0 || cg.bloques_aula_recursos > 0)
      ) {
        return false;
      }
      if (
        filtroCargaPie === 'SIN_PIE' &&
        (cg.profesor_pie_id || cg.bloques_co_docencia > 0 || cg.bloques_aula_recursos > 0)
      ) {
        return false;
      }
      if (!busquedaCargas.trim()) return true;
      const q = busquedaCargas.toLowerCase();
      return (
        cg.asignatura.toLowerCase().includes(q) ||
        (cg.curso?.nombre || '').toLowerCase().includes(q) ||
        (cg.profesor_regular?.nombre || '').toLowerCase().includes(q) ||
        (cg.profesor_pie?.nombre || '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (ordenCargas === 'curso_asc') {
        const dCurso = getOrdenEscolar(a.curso?.nombre) - getOrdenEscolar(b.curso?.nombre);
        return dCurso !== 0 ? dCurso : a.asignatura.localeCompare(b.asignatura, 'es');
      }
      if (ordenCargas === 'asignatura_asc') {
        const dAsig = a.asignatura.localeCompare(b.asignatura, 'es');
        return dAsig !== 0 ? dAsig : getOrdenEscolar(a.curso?.nombre) - getOrdenEscolar(b.curso?.nombre);
      }
      if (ordenCargas === 'profesor_asc') {
        return (a.profesor_regular?.nombre || '').localeCompare(b.profesor_regular?.nombre || '', 'es');
      }
      if (ordenCargas === 'horas_desc') return (b.bloques_totales || 0) - (a.bloques_totales || 0);
      if (ordenCargas === 'horas_asc') return (a.bloques_totales || 0) - (b.bloques_totales || 0);
      return a.id - b.id;
    });

  const profesoresFiltrados = profesores
    .filter((p) => {
      if (filtroProfTipo !== 'TODOS' && p.tipo !== filtroProfTipo) return false;
      const diff = (p.total_horas_asignadas ?? 0) - (p.horas_contrato ?? 0);
      if (filtroProfEstado === 'EQUILIBRADO' && diff !== 0) return false;
      if (filtroProfEstado === 'POR_ASIGNAR' && diff >= 0) return false;
      if (filtroProfEstado === 'SOBREASIGNADO' && diff <= 0) return false;
      if (!busquedaProfs.trim()) return true;
      return p.nombre.toLowerCase().includes(busquedaProfs.toLowerCase());
    })
    .sort((a, b) => {
      if (ordenProfs === 'nombre_asc') return a.nombre.localeCompare(b.nombre, 'es');
      if (ordenProfs === 'nombre_desc') return b.nombre.localeCompare(a.nombre, 'es');
      if (ordenProfs === 'contrato_desc') return (b.horas_contrato ?? 0) - (a.horas_contrato ?? 0);
      if (ordenProfs === 'asignadas_desc') return (b.total_horas_asignadas ?? 0) - (a.total_horas_asignadas ?? 0);
      if (ordenProfs === 'aula_desc') return (b.horas_pedagogicas_asignadas ?? 0) - (a.horas_pedagogicas_asignadas ?? 0);
      if (ordenProfs === 'diferencia_desc') {
        const diffA = (a.total_horas_asignadas ?? 0) - (a.horas_contrato ?? 0);
        const diffB = (b.total_horas_asignadas ?? 0) - (b.horas_contrato ?? 0);
        return diffB - diffA;
      }
      return a.id - b.id;
    });

  const cursosFiltrados = cursos
    .filter((c) => {
      if (filtroNivelCurso !== 'TODOS' && c.nivel !== filtroNivelCurso) return false;
      if (!busquedaCursos.trim()) return true;
      return c.nombre.toLowerCase().includes(busquedaCursos.toLowerCase());
    })
    .sort((a, b) => {
      if (ordenCursos === 'escolar_asc') return getOrdenEscolar(a.nombre) - getOrdenEscolar(b.nombre);
      return a.nombre.localeCompare(b.nombre, 'es');
    });

  const materiasFiltradas = materias
    .filter((m) => {
      if (filtroAreaMateria !== 'TODAS' && (m.area || 'General') !== filtroAreaMateria) return false;
      if (!busquedaMaterias.trim()) return true;
      return m.nombre.toLowerCase().includes(busquedaMaterias.toLowerCase());
    })
    .sort((a, b) => {
      if (ordenMaterias === 'nombre_asc') return a.nombre.localeCompare(b.nombre, 'es');
      if (ordenMaterias === 'nombre_desc') return b.nombre.localeCompare(a.nombre, 'es');
      const dArea = (a.area || 'General').localeCompare(b.area || 'General', 'es');
      return dArea !== 0 ? dArea : a.nombre.localeCompare(b.nombre, 'es');
    });

  // Cargar todos los datos en 1 sola llamada (/dashboard/bootstrap, sin N+1 ni parpadeos)
  const cargarTodo = useCallback(async (silencioso = false) => {
    const mostrarLoader = !silencioso && !yaCargoRef.current;
    try {
      if (mostrarLoader) setCargandoDatos(true);
      const opts: RequestInit = { cache: 'no-store' };
      const resBoot = await fetch(`${apiBaseUrl}/dashboard/bootstrap`, opts);
      if (resBoot.ok) {
        const boot = await resBoot.json();
        if (Array.isArray(boot.materias)) setMaterias(boot.materias);
        if (Array.isArray(boot.cursos)) setCursos(boot.cursos);
        if (Array.isArray(boot.profesores)) setProfesores(boot.profesores);
        if (Array.isArray(boot.cargas)) setCargas(boot.cargas);
        if (Array.isArray(boot.bandas)) setBandas(boot.bandas);
        if (Array.isArray(boot.grupos)) setGrupos(boot.grupos);
        if (boot.stats) setStats(boot.stats);
        yaCargoRef.current = true;
        return;
      }

      // Respaldo por compatibilidad si se conecta a un backend antiguo sin /dashboard/bootstrap
      const [resMaterias, resCursos, resProfs, resCargas, resBandas, resGrupos, resStats] = await Promise.all([
        fetch(`${apiBaseUrl}/materias`, opts),
        fetch(`${apiBaseUrl}/cursos`, opts),
        fetch(`${apiBaseUrl}/profesores`, opts),
        fetch(`${apiBaseUrl}/cargas-academicas`, opts),
        fetch(`${apiBaseUrl}/bandas-electivas`, opts),
        fetch(`${apiBaseUrl}/grupos-colaborativos`, opts),
        fetch(`${apiBaseUrl}/stats`, opts),
      ]);

      if (resMaterias.ok) setMaterias(await resMaterias.json());
      if (resCursos.ok) setCursos(await resCursos.json());
      if (resProfs.ok) setProfesores(await resProfs.json());
      if (resCargas.ok) setCargas(await resCargas.json());
      if (resBandas.ok) setBandas(await resBandas.json());
      if (resGrupos.ok) setGrupos(await resGrupos.json());
      if (resStats.ok) setStats(await resStats.json());
      yaCargoRef.current = true;
    } catch (err: any) {
      console.error('Error al cargar datos:', err);
    } finally {
      if (mostrarLoader) setCargandoDatos(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    cargarTodo(false);
  }, [cargarTodo]);

  useEffect(() => {
    if (syncVersion > 0) {
      cargarTodo(true);
    }
  }, [syncVersion, cargarTodo]);

  useEffect(() => {
    if (alerta) {
      const timer = setTimeout(() => setAlerta(null), 4000);
      return () => clearTimeout(timer);
    }
  }, [alerta]);

  // --- HANDLERS ---
  const handleCrearProfesor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nuevoProfNombre.trim()) {
      setAlerta({ tipo: 'error', mensaje: 'Debe ingresar el nombre del docente.' });
      return;
    }
    try {
      const res = await fetch(`${apiBaseUrl}/profesores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: nuevoProfNombre.trim(),
          tipo: nuevoProfTipo,
          jornada_laboral: nuevoProfJornada,
          bloques_no_disponibles: nuevoProfBloquesNoDisp.trim() || null,
          beneficio_epja_ingreso_tardio: nuevoProfBeneficioEpja,
          asiste_consejo_profesores: nuevoProfAsisteConsejo,
          horas_contrato: Number(nuevoProfHoras),
          horas_ley_20903: Number(nuevoProfLey),
          horas_coordinacion: Number(nuevoProfCoord),
          horas_atencion_apoderados: Number(nuevoProfApod),
          horas_trabajo_pedagogico: Number(nuevoProfTrabPed),
        }),
      });
      if (!res.ok) throw new Error('Error al registrar docente.');
      setNuevoProfNombre('');
      setNuevoProfBloquesNoDisp('');
      setNuevoProfAsisteConsejo(true);
      setAlerta({ tipo: 'exito', mensaje: 'Docente registrado con su disponibilidad y jornada.' });
      await cargarTodo();
    } catch (err: any) {
      setAlerta({ tipo: 'error', mensaje: err.message });
    }
  };

  const handleIniciarEdicionProfesor = (p: Profesor) => {
    setEditandoProfId(p.id);
    setEditProfForm({
      nombre: p.nombre,
      tipo: p.tipo,
      jornada_laboral: (p.jornada_laboral as any) || 'COMPLETA',
      bloques_no_disponibles: p.bloques_no_disponibles || '',
      beneficio_epja_ingreso_tardio: p.beneficio_epja_ingreso_tardio === true,
      asiste_consejo_profesores: p.asiste_consejo_profesores !== false,
      horas_contrato: p.horas_contrato ?? 38,
      minutos_lectivos_manual: p.minutos_lectivos_manual ?? null,
      minutos_ley_20903: p.minutos_ley_20903 ?? (p.horas_ley_20903 || 0) * MINUTOS_POR_BLOQUE,
      minutos_coordinacion: p.minutos_coordinacion ?? (p.horas_coordinacion || 0) * MINUTOS_POR_BLOQUE,
      minutos_reunion_pie: p.minutos_reunion_pie ?? (p.horas_atencion_apoderados || 0) * MINUTOS_POR_BLOQUE,
      minutos_trabajo_pedagogico: p.minutos_trabajo_pedagogico ?? (p.horas_trabajo_pedagogico || 0) * MINUTOS_POR_BLOQUE,
      minutos_colaborativo_pie: p.minutos_colaborativo_pie ?? (p.minutos_colaborativo_calculados || 0),
      minutos_recreo: p.minutos_recreo ?? 170,
    });
  };

  const handleGuardarEdicionProfesor = async (id: number) => {
    if (!editProfForm || !editProfForm.nombre.trim()) {
      setAlerta({ tipo: 'error', mensaje: 'El nombre del docente no puede estar vacío.' });
      return;
    }
    try {
      setGuardandoProfEdit(true);
      const res = await fetch(`${apiBaseUrl}/profesores/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: editProfForm.nombre.trim(),
          tipo: editProfForm.tipo,
          jornada_laboral: editProfForm.jornada_laboral,
          bloques_no_disponibles: editProfForm.bloques_no_disponibles.trim() || null,
          beneficio_epja_ingreso_tardio: editProfForm.beneficio_epja_ingreso_tardio,
          asiste_consejo_profesores: editProfForm.asiste_consejo_profesores,
          horas_contrato: Number(editProfForm.horas_contrato),
          horas_ley_20903: Math.max(0, Math.min(6, Math.round(editProfForm.minutos_ley_20903 / MINUTOS_POR_BLOQUE))),
          horas_coordinacion: Math.max(0, Math.min(3, Math.round(editProfForm.minutos_coordinacion / MINUTOS_POR_BLOQUE))),
          horas_atencion_apoderados: Math.max(0, Math.min(2, Math.round(editProfForm.minutos_reunion_pie / MINUTOS_POR_BLOQUE))),
          horas_trabajo_pedagogico: Math.max(0, Math.min(6, Math.round(editProfForm.minutos_trabajo_pedagogico / MINUTOS_POR_BLOQUE))),
          minutos_lectivos_manual: editProfForm.minutos_lectivos_manual,
          minutos_ley_20903: Number(editProfForm.minutos_ley_20903),
          minutos_coordinacion: Number(editProfForm.minutos_coordinacion),
          minutos_reunion_pie: Number(editProfForm.minutos_reunion_pie),
          minutos_trabajo_pedagogico: Number(editProfForm.minutos_trabajo_pedagogico),
          minutos_colaborativo_pie: Number(editProfForm.minutos_colaborativo_pie),
          minutos_recreo: Number(editProfForm.minutos_recreo),
        }),
      });
      if (!res.ok) throw new Error('Error al actualizar el desglose del docente.');
      setAlerta({ tipo: 'exito', mensaje: `Desglose Carga Horaria de "${editProfForm.nombre}" actualizado en horas y minutos.` });
      setEditandoProfId(null);
      setEditProfForm(null);
      await cargarTodo();
    } catch (err: any) {
      setAlerta({ tipo: 'error', mensaje: err.message });
    } finally {
      setGuardandoProfEdit(false);
    }
  };

  const handleAutoRellenarProfesor = async (id: number, nombre: string) => {
    try {
      const res = await fetch(`${apiBaseUrl}/profesores/${id}/auto-rellenar`, { method: 'POST' });
      if (!res.ok) throw new Error('No se pudo auto-rellenar el saldo del docente.');
      setAlerta({
        tipo: 'exito',
        mensaje: `Saldo de horas/minutos no lectivos rellenado automáticamente para "${nombre}".`,
      });
      await cargarTodo();
    } catch (err: any) {
      setAlerta({ tipo: 'error', mensaje: err.message });
    }
  };

  const handleAutoRellenarTodos = async () => {
    try {
      setCargandoDatos(true);
      const res = await fetch(`${apiBaseUrl}/profesores/auto-rellenar-todos`, { method: 'POST' });
      if (!res.ok) throw new Error('No se pudieron auto-rellenar las horas faltantes.');
      setAlerta({
        tipo: 'exito',
        mensaje: 'Horas y minutos restantes rellenados automáticamente con Trabajo Pedagógico y actividades no lectivas para todos los docentes.',
      });
      await cargarTodo();
    } catch (err: any) {
      setAlerta({ tipo: 'error', mensaje: err.message });
    } finally {
      setCargandoDatos(false);
    }
  };

  const handleAutoConfigurarLocal = async () => {
    if (onAutoConfigurarTodo) {
      onAutoConfigurarTodo();
      return;
    }
    try {
      setAutoconfigurando(true);
      const res = await fetch(`${apiBaseUrl}/auto-configurar-todo`, { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Error al autoconfigurar el colegio.');
      }
      setAlerta({
        tipo: 'exito',
        mensaje: 'Colegio autoconfigurado y horario generado exitosamente al 100% sin ventanas.',
      });
      await cargarTodo();
      onGenerarHorarioYVer();
    } catch (e: any) {
      setAlerta({ tipo: 'error', mensaje: e.message });
    } finally {
      setAutoconfigurando(false);
    }
  };

  const solicitarConfirmacion = (
    titulo: string,
    mensaje: string,
    onConfirm: () => Promise<void> | void,
    variante: 'danger' | 'warning' | 'info' = 'danger',
    textoConfirmar = 'Eliminar'
  ) => {
    setConfirmModal({ isOpen: true, titulo, mensaje, textoConfirmar, variante, onConfirm });
  };

  const handleEliminarProfesor = (id: number) => {
    solicitarConfirmacion(
      'Eliminar docente',
      '¿Seguro que deseas eliminar a este docente y todas sus asignaciones asociadas? Esta acción no se puede deshacer.',
      async () => {
        const prevProfs = profesores;
        setProfesores((curr) => curr.filter((p) => p.id !== id));
        try {
          const res = await fetch(`${apiBaseUrl}/profesores/${id}`, { method: 'DELETE' });
          if (!res.ok) throw new Error('Error al eliminar docente.');
          setAlerta({ tipo: 'exito', mensaje: 'Docente eliminado correctamente.' });
          cargarTodo(true);
        } catch (err: any) {
          setProfesores(prevProfs);
          setAlerta({ tipo: 'error', mensaje: err.message });
        }
      }
    );
  };

  const handleIniciarEdicionCurso = (c: Curso) => {
    setEditandoCursoId(c.id);
    setEditCursoForm({
      nombre: c.nombre,
      nivel: c.nivel as NivelCurso,
      jornada: (c.jornada || 'COMPLETA') as 'MAÑANA' | 'TARDE' | 'COMPLETA' | 'VESPERTINA',
    });
  };

  const handleGuardarEdicionCurso = async (cursoId: number) => {
    if (!editCursoForm || !editCursoForm.nombre.trim()) {
      setAlerta({ tipo: 'error', mensaje: 'El nombre del curso no puede estar vacío.' });
      return;
    }
    const prevCursos = cursos;
    const nombreLimpio = editCursoForm.nombre.trim();
    const nivelNuevo = editCursoForm.nivel;
    const jornadaNueva = editCursoForm.jornada;

    // Optimista 0 ms
    setCursos((curr) =>
      curr.map((c) => (c.id === cursoId ? { ...c, nombre: nombreLimpio, nivel: nivelNuevo, jornada: jornadaNueva } : c))
    );
    setEditandoCursoId(null);
    setEditCursoForm(null);

    try {
      setGuardandoCursoEdit(true);
      const res = await fetch(`${apiBaseUrl}/cursos/${cursoId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: nombreLimpio,
          nivel: nivelNuevo,
          jornada: jornadaNueva,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Error al actualizar el curso.');
      }
      setAlerta({ tipo: 'exito', mensaje: 'Curso actualizado correctamente.' });
      cargarTodo(true);
    } catch (err: any) {
      setCursos(prevCursos);
      setAlerta({ tipo: 'error', mensaje: err.message });
    } finally {
      setGuardandoCursoEdit(false);
    }
  };

  const handleCrearCurso = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nuevoCursoNombre.trim()) {
      setAlerta({ tipo: 'error', mensaje: 'Debe ingresar el nombre del curso.' });
      return;
    }
    const nombreNuevo = nuevoCursoNombre.trim();
    const tempId = -Date.now();
    const prevCursos = cursos;
    setCursos((curr) => [
      ...curr,
      { id: tempId, nombre: nombreNuevo, nivel: nuevoCursoNivel, jornada: nuevoCursoJornada } as Curso,
    ]);
    setNuevoCursoNombre('');

    try {
      const res = await fetch(`${apiBaseUrl}/cursos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: nombreNuevo,
          nivel: nuevoCursoNivel,
          jornada: nuevoCursoJornada,
        }),
      });
      if (!res.ok) throw new Error('Error al guardar curso.');
      const creado: Curso = await res.json();
      setCursos((curr) => curr.map((c) => (c.id === tempId ? creado : c)));
      setAlerta({ tipo: 'exito', mensaje: 'Curso registrado exitosamente.' });
      cargarTodo(true);
    } catch (err: any) {
      setCursos(prevCursos);
      setNuevoCursoNombre(nombreNuevo);
      setAlerta({ tipo: 'error', mensaje: err.message });
    }
  };

  const handleEliminarCurso = (id: number) => {
    solicitarConfirmacion(
      'Eliminar curso',
      '¿Seguro que deseas eliminar este curso y todas sus cargas académicas asociadas?',
      async () => {
        const prevCursos = cursos;
        setCursos((curr) => curr.filter((c) => c.id !== id));
        try {
          const res = await fetch(`${apiBaseUrl}/cursos/${id}`, { method: 'DELETE' });
          if (!res.ok) throw new Error('Error al eliminar curso.');
          setAlerta({ tipo: 'exito', mensaje: 'Curso eliminado.' });
          cargarTodo(true);
        } catch (err: any) {
          setCursos(prevCursos);
          setAlerta({ tipo: 'error', mensaje: err.message });
        }
      }
    );
  };

  const handleCrearMateria = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nuevaMateriaNombre.trim()) {
      setAlerta({ tipo: 'error', mensaje: 'Indique el nombre de la materia.' });
      return;
    }
    const nombreNuevo = nuevaMateriaNombre.trim();
    const areaNueva = nuevaMateriaArea;
    const tempId = -Date.now();
    const prevMaterias = materias;
    setMaterias((curr) => [...curr, { id: tempId, nombre: nombreNuevo, area: areaNueva }]);
    setNuevaMateriaNombre('');

    try {
      const res = await fetch(`${apiBaseUrl}/materias`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: nombreNuevo, area: areaNueva }),
      });
      if (!res.ok) throw new Error('Error al guardar materia en el catálogo.');
      const creada: Materia = await res.json();
      setMaterias((curr) => curr.map((m) => (m.id === tempId ? creada : m)));
      setAlerta({ tipo: 'exito', mensaje: 'Materia guardada en el catálogo.' });
      cargarTodo(true);
    } catch (err: any) {
      setMaterias(prevMaterias);
      setNuevaMateriaNombre(nombreNuevo);
      setAlerta({ tipo: 'error', mensaje: err.message });
    }
  };

  const handleIniciarEdicionMateria = (m: Materia) => {
    setEditandoMateriaId(m.id);
    setEditMateriaNombre(m.nombre);
    setEditMateriaArea(m.area || 'General');
  };

  const handleCancelarEdicionMateria = () => {
    setEditandoMateriaId(null);
    setEditMateriaNombre('');
    setEditMateriaArea('General');
  };

  const handleGuardarEdicionMateria = async (materiaId: number) => {
    if (!editMateriaNombre.trim()) {
      setAlerta({ tipo: 'error', mensaje: 'El nombre de la asignatura no puede estar vacío.' });
      return;
    }
    const prevMaterias = materias;
    const nombreLimpio = editMateriaNombre.trim();
    const areaLimpia = editMateriaArea || 'General';
    setMaterias((curr) =>
      curr.map((m) => (m.id === materiaId ? { ...m, nombre: nombreLimpio, area: areaLimpia } : m))
    );
    handleCancelarEdicionMateria();

    try {
      const res = await fetch(`${apiBaseUrl}/materias/${materiaId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: nombreLimpio,
          area: areaLimpia,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Error al actualizar asignatura.');
      }
      setAlerta({ tipo: 'exito', mensaje: 'Asignatura actualizada correctamente.' });
      cargarTodo(true);
    } catch (err: any) {
      setMaterias(prevMaterias);
      setAlerta({ tipo: 'error', mensaje: err.message });
    }
  };

  const handleEliminarMateria = (m: Materia) => {
    solicitarConfirmacion(
      'Eliminar asignatura',
      `¿Seguro que deseas eliminar "${m.nombre}" del catálogo institucional?`,
      async () => {
        const prevMaterias = materias;
        setMaterias((curr) => curr.filter((x) => x.id !== m.id));
        if (editandoMateriaId === m.id) handleCancelarEdicionMateria();
        try {
          const res = await fetch(`${apiBaseUrl}/materias/${m.id}`, { method: 'DELETE' });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.detail || 'Error al eliminar asignatura.');
          }
          setAlerta({ tipo: 'exito', mensaje: `Asignatura "${m.nombre}" eliminada.` });
          cargarTodo(true);
        } catch (err: any) {
          setMaterias(prevMaterias);
          setAlerta({ tipo: 'error', mensaje: err.message });
        }
      },
      'danger'
    );
  };

  const handleCrearCarga = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cargaCursoId || !cargaProfRegularId) {
      setAlerta({ tipo: 'error', mensaje: 'Debe seleccionar un curso y un profesor titular.' });
      return;
    }

    const asignaturaFinal = modoManualAsignatura
      ? cargaAsignaturaManual.trim()
      : materias.find((m) => m.id === Number(cargaMateriaId))?.nombre;

    if (!asignaturaFinal) {
      setAlerta({ tipo: 'error', mensaje: 'Debe especificar el nombre de la asignatura.' });
      return;
    }

    if (tieneApoyoPie && !cargaProfPieId) {
      setAlerta({ tipo: 'error', mensaje: 'Debe seleccionar una Educadora PIE para la co-docencia.' });
      return;
    }

    try {
      const payload = {
        curso_id: Number(cargaCursoId),
        profesor_regular_id: Number(cargaProfRegularId),
        profesor_pie_id: tieneApoyoPie ? Number(cargaProfPieId) : null,
        asignatura: asignaturaFinal,
        bloques_totales: Number(cargaBloquesTotales),
        bloques_co_docencia: tieneApoyoPie ? Number(cargaBloquesCoDocencia) : 0,
        bloques_aula_recursos: tieneApoyoPie ? Number(cargaBloquesAR) : 0,
        horas_colaborativo: 0,
        requiere_pie: Boolean(tieneApoyoPie),
      };

      const res = await fetch(`${apiBaseUrl}/cargas-academicas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.detail || 'Error al guardar la asignación.');
      }

      setAlerta({ tipo: 'exito', mensaje: 'Asignación académica registrada con éxito.' });
      setCargaAsignaturaManual('');
      await cargarTodo();
    } catch (err: any) {
      setAlerta({ tipo: 'error', mensaje: err.message });
    }
  };

  const handleIniciarEdicionCarga = (cg: CargaAcademica) => {
    setEditandoCargaId(cg.id);
    setEditCargaForm({
      curso_id: cg.curso_id,
      asignatura: cg.asignatura,
      profesor_regular_id: cg.profesor_regular_id,
      profesor_pie_id: cg.profesor_pie_id ?? null,
      bloques_totales: cg.bloques_totales || 4,
      bloques_co_docencia: cg.bloques_co_docencia || 0,
      bloques_aula_recursos: cg.bloques_aula_recursos || 0,
    });
  };

  const handleGuardarEdicionCarga = async (cargaId: number) => {
    if (!editCargaForm || !editCargaForm.asignatura.trim()) {
      setAlerta({ tipo: 'error', mensaje: 'Indica el nombre de la asignatura.' });
      return;
    }
    try {
      setGuardandoCargaEdit(true);
      const co = editCargaForm.profesor_pie_id
        ? Math.min(Number(editCargaForm.bloques_co_docencia) || 0, Number(editCargaForm.bloques_totales) || 1)
        : 0;
      const ar = editCargaForm.profesor_pie_id ? Number(editCargaForm.bloques_aula_recursos) || 0 : 0;
      const res = await fetch(`${apiBaseUrl}/cargas-academicas/${cargaId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          curso_id: Number(editCargaForm.curso_id),
          profesor_regular_id: Number(editCargaForm.profesor_regular_id),
          profesor_pie_id: editCargaForm.profesor_pie_id ? Number(editCargaForm.profesor_pie_id) : null,
          asignatura: editCargaForm.asignatura.trim(),
          bloques_totales: Number(editCargaForm.bloques_totales),
          bloques_co_docencia: co,
          bloques_aula_recursos: ar,
          horas_colaborativo: 0,
          requiere_pie: Boolean(editCargaForm.profesor_pie_id && (co > 0 || ar > 0)),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Error al actualizar carga académica.');
      }
      setEditandoCargaId(null);
      setEditCargaForm(null);
      setAlerta({ tipo: 'exito', mensaje: 'Carga horaria actualizada correctamente.' });
      await cargarTodo();
    } catch (err: any) {
      setAlerta({ tipo: 'error', mensaje: err.message });
    } finally {
      setGuardandoCargaEdit(false);
    }
  };

  const handleEliminarCarga = (id: number) => {
    solicitarConfirmacion(
      'Eliminar carga horaria',
      '¿Seguro que deseas eliminar esta asignación académica?',
      async () => {
        const prevCargas = cargas;
        setCargas((curr) => curr.filter((c) => c.id !== id));
        try {
          const res = await fetch(`${apiBaseUrl}/cargas-academicas/${id}`, { method: 'DELETE' });
          if (!res.ok) throw new Error('Error al eliminar carga.');
          setAlerta({ tipo: 'exito', mensaje: 'Carga eliminada correctamente.' });
          cargarTodo(true);
        } catch (err: any) {
          setCargas(prevCargas);
          setAlerta({ tipo: 'error', mensaje: err.message });
        }
      }
    );
  };

  // --- BANDA ELECTIVA HANDLERS ---
  const handleAddItemBanda = () => {
    setBandaItems([...bandaItems, { profesor_id: 0, asignatura: '', sala: '' }]);
  };

  const handleRemoveItemBanda = (idx: number) => {
    if (bandaItems.length <= 1) return;
    setBandaItems(bandaItems.filter((_, i) => i !== idx));
  };

  const handleIniciarEdicionBanda = (b: BandaElectiva) => {
    setEditandoBandaId(b.id);
    setBandaNombre(b.nombre);
    setBandaBloques(Number(b.bloques_semanales) || 6);
    setBandaBloquesPorDia((b.bloques_por_dia === 3 ? 3 : 2) as 2 | 3);
    setBandaPreferencia(b.preferencia_horario);
    setBandaCursosIds((b.cursos || []).map((c) => c.id));
    setBandaItems(
      (b.items && b.items.length > 0
        ? b.items.map((it) => ({
            profesor_id: Number(it.profesor_id),
            asignatura: it.asignatura,
            sala: it.sala || '',
          }))
        : [
            { profesor_id: 0, asignatura: '', sala: '' },
            { profesor_id: 0, asignatura: '', sala: '' },
          ])
    );
  };

  const handleCancelarEdicionBanda = () => {
    setEditandoBandaId(null);
    setBandaNombre('Banda Electivo 1 (3° y 4° Medio)');
    setBandaBloques(6);
    setBandaBloquesPorDia(2);
    setBandaPreferencia('PRIMERA_HORA');
    setBandaCursosIds([]);
    setBandaItems([
      { profesor_id: 0, asignatura: '', sala: '' },
      { profesor_id: 0, asignatura: '', sala: '' },
    ]);
  };

  const handleCrearBanda = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bandaNombre.trim()) {
      setAlerta({ tipo: 'error', mensaje: 'Indique un nombre para la banda electiva.' });
      return;
    }
    if (bandaCursosIds.length === 0) {
      setAlerta({ tipo: 'error', mensaje: 'Seleccione al menos un curso (ej: 3° Medio y 4° Medio).' });
      return;
    }
    const itemsValidos = bandaItems.filter((it) => it.profesor_id > 0 && it.asignatura.trim().length > 0);
    if (itemsValidos.length < 1) {
      setAlerta({ tipo: 'error', mensaje: 'Agrega al menos 1 asignatura electiva con docente asignado.' });
      return;
    }

    try {
      const payload = {
        nombre: bandaNombre.trim(),
        bloques_semanales: Number(bandaBloques),
        bloques_por_dia: Number(bandaBloquesPorDia),
        preferencia_horario: bandaPreferencia,
        cursos_ids: bandaCursosIds,
        items: itemsValidos.map((it) => ({
          profesor_id: Number(it.profesor_id),
          asignatura: it.asignatura.trim(),
          sala: it.sala?.trim() || null,
        })),
      };

      const esEdicion = editandoBandaId !== null;
      const url = esEdicion
        ? `${apiBaseUrl}/bandas-electivas/${editandoBandaId}`
        : `${apiBaseUrl}/bandas-electivas`;
      const res = await fetch(url, {
        method: esEdicion ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al guardar la banda electiva.');
      }

      handleCancelarEdicionBanda();
      setAlerta({
        tipo: 'exito',
        mensaje: esEdicion
          ? 'Banda de electivos actualizada correctamente.'
          : 'Banda de electivos simultáneos registrada.',
      });
      await cargarTodo();
    } catch (err: any) {
      setAlerta({ tipo: 'error', mensaje: err.message });
    }
  };

  const handleActualizarConfigBanda = async (
    banda: BandaElectiva,
    nuevaPref: 'PRIMERA_HORA' | 'ULTIMA_HORA' | 'LIBRE',
    nuevosBlqPorDia: 2 | 3
  ) => {
    try {
      const res = await fetch(`${apiBaseUrl}/bandas-electivas/${banda.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: banda.nombre,
          bloques_semanales: Number(banda.bloques_semanales),
          bloques_por_dia: Number(nuevosBlqPorDia),
          preferencia_horario: nuevaPref,
          cursos_ids: (banda.cursos || []).map((c) => c.id),
          items: (banda.items || []).map((it) => ({
            profesor_id: Number(it.profesor_id),
            asignatura: it.asignatura,
            sala: it.sala || null,
          })),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'No se pudo actualizar la banda electiva.');
      }
      setAlerta({
        tipo: 'exito',
        mensaje: `Banda "${banda.nombre}" actualizada (${nuevosBlqPorDia === 3 ? '3 bloques seguidos/día' : '2 bloques/día'}).`,
      });
      await cargarTodo();
    } catch (err: any) {
      setAlerta({ tipo: 'error', mensaje: err.message || 'Error al actualizar la banda electiva.' });
    }
  };

  const handleEliminarBanda = (id: number) => {
    solicitarConfirmacion(
      'Eliminar banda de electivos',
      '¿Seguro que deseas eliminar esta banda de electivos simultáneos?',
      async () => {
        try {
          const res = await fetch(`${apiBaseUrl}/bandas-electivas/${id}`, { method: 'DELETE' });
          if (!res.ok) throw new Error('Error al eliminar banda electiva.');
          if (editandoBandaId === id) handleCancelarEdicionBanda();
          setAlerta({ tipo: 'exito', mensaje: 'Banda electiva eliminada.' });
          await cargarTodo();
        } catch (err: any) {
          setAlerta({ tipo: 'error', mensaje: err.message });
        }
      }
    );
  };

  // --- GRUPO COLABORATIVO HANDLERS ---
  const handleGuardarGrupo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grupoNombre.trim()) {
      setAlerta({ tipo: 'error', mensaje: 'Indique el nombre del grupo colaborativo.' });
      return;
    }
    if (grupoProfesoresIds.length < 2) {
      setAlerta({ tipo: 'error', mensaje: 'Seleccione al menos 2 profesores para el trabajo colaborativo.' });
      return;
    }

    try {
      const payload = {
        nombre: grupoNombre.trim(),
        bloques_semanales: Number(grupoBloques),
        sala: grupoSala.trim() || 'Sala de Profesores',
        profesores_ids: grupoProfesoresIds,
      };

      const url = editandoGrupoId
        ? `${apiBaseUrl}/grupos-colaborativos/${editandoGrupoId}`
        : `${apiBaseUrl}/grupos-colaborativos`;
      const method = editandoGrupoId ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.detail || 'Error al guardar grupo colaborativo.');
      }

      setAlerta({
        tipo: 'exito',
        mensaje: editandoGrupoId
          ? 'Equipo colaborativo actualizado correctamente.'
          : 'Grupo colaborativo multi-docente registrado.',
      });
      handleCancelarEdicionGrupo();
      await cargarTodo();
    } catch (err: any) {
      setAlerta({ tipo: 'error', mensaje: err.message });
    }
  };

  const handleIniciarEdicionGrupo = (g: GrupoColaborativo) => {
    setEditandoGrupoId(g.id);
    setGrupoNombre(g.nombre);
    setGrupoBloques(g.bloques_semanales || 2);
    setGrupoSala(g.sala || 'Sala de Profesores');
    setGrupoProfesoresIds(g.profesores ? g.profesores.map((p) => p.id) : []);
  };

  const handleCancelarEdicionGrupo = () => {
    setEditandoGrupoId(null);
    setGrupoNombre('Equipo Colaborativo');
    setGrupoBloques(2);
    setGrupoSala('Sala de Profesores');
    setGrupoProfesoresIds([]);
  };

  const handleEliminarGrupo = (id: number) => {
    solicitarConfirmacion(
      'Eliminar equipo colaborativo',
      '¿Seguro que deseas eliminar este grupo de trabajo colaborativo Decreto 170?',
      async () => {
        try {
          const res = await fetch(`${apiBaseUrl}/grupos-colaborativos/${id}`, { method: 'DELETE' });
          if (!res.ok) throw new Error('Error al eliminar grupo colaborativo.');
          if (editandoGrupoId === id) {
            handleCancelarEdicionGrupo();
          }
          setAlerta({ tipo: 'exito', mensaje: 'Grupo colaborativo eliminado.' });
          await cargarTodo();
        } catch (err: any) {
          setAlerta({ tipo: 'error', mensaje: err.message });
        }
      }
    );
  };

  const handleCompletarJec = async () => {
    try {
      const res = await fetch(`${apiBaseUrl}/cursos/completar-cargas-jec`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Error al completar cargas JEC');
      setAlerta({
        tipo: 'exito',
        mensaje: data.message,
      });
      await cargarTodo();
    } catch (err: any) {
      setAlerta({ tipo: 'error', mensaje: err.message || 'Error al completar cargas JEC' });
    }
  };

  const profsSobreasignados = profesores.filter((p) => (p.diferencia_contrato ?? 0) < 0);
  const profsEquilibrados = profesores.filter((p) => (p.diferencia_contrato ?? 0) === 0);
  const cargasConPie = cargas.filter((c) => Boolean(c.profesor_pie_id && ((c.bloques_co_docencia || 0) > 0 || (c.bloques_aula_recursos || 0) > 0)));
  const listoParaGenerar = cursos.length > 0 && profesores.length > 0 && cargas.length > 0;

  // Capacidad semanal de bloques por curso (alineada con solver.py)
  const getCapacidadCurso = (curso: Curso): number => {
    const nombre = (curso.nombre || '').trim();
    const nivel = (curso.nivel || '').trim();
    const jornada = curso.jornada || 'COMPLETA';
    if (nivel === 'EPJA' || jornada === 'VESPERTINA') return 11;
    if (nivel === 'Parvularia') {
      if (jornada === 'TARDE' || nombre.includes('Pre')) return 20;
      return 30;
    }
    if (nivel === 'Basica') {
      if (nombre.startsWith('1°') || nombre.startsWith('2°') || jornada === 'MAÑANA') return 30;
      return 38;
    }
    return 42;
  };

  // Bloques asignados por curso (cargas regulares + bandas electivas vinculadas)
  const bloquesAsignadosPorCurso = cursos.reduce<Record<number, number>>((acc, c) => {
    const sumCargas = cargas
      .filter((cg) => cg.curso_id === c.id)
      .reduce((s, cg) => s + (cg.bloques_totales || cg.bloques_requeridos || 0), 0);
    const sumBandas = bandas
      .filter((b) => (b.cursos || []).some((bc) => bc.id === c.id))
      .reduce((s, b) => s + (b.bloques_semanales || 0), 0);
    acc[c.id] = sumCargas + sumBandas;
    return acc;
  }, {});

  const handleCambiarHorasNuevoProf = (horas: number) => {
    const h = Math.max(1, Math.min(44, Number(horas) || 0));
    setNuevoProfHoras(h);
    // Distribución sugerida proporcional Ley 20.903 (aprox. 35% no lectivo)
    const noLectTotal = Math.max(0, Math.round(h * 0.35));
    const ley = Math.min(15, Math.max(0, Math.round(noLectTotal * 0.45)));
    const coord = Math.min(10, h >= 20 ? 2 : h >= 10 ? 1 : 0);
    const apod = h >= 20 ? 1 : 0;
    const trab = Math.min(10, Math.max(0, noLectTotal - ley - coord - apod));
    setNuevoProfLey(ley);
    setNuevoProfCoord(coord);
    setNuevoProfApod(apod);
    setNuevoProfTrabPed(trab);
  };

  const bloqueosNuevoProfCount = nuevoProfBloquesNoDisp
    ? nuevoProfBloquesNoDisp.split(',').map((s) => s.trim()).filter(Boolean).length
    : 0;

  const pasosFlujo: Array<{
    id: PasoFlujo;
    num: number;
    titulo: string;
    corto: string;
    opcional?: boolean;
    conteo?: number;
    estado: 'ok' | 'alerta' | 'pendiente' | 'opcional';
    ayuda: string;
  }> = [
    {
      id: 'cursos',
      num: 1,
      titulo: 'Cursos y Jornadas',
      corto: 'Cursos',
      conteo: cursos.length,
      estado: cursos.length > 0 ? 'ok' : 'pendiente',
      ayuda: 'Define los cursos del establecimiento y su jornada (Parvularia, Básica, Media o EPJA).',
    },
    {
      id: 'materias',
      num: 2,
      titulo: 'Catálogo de Asignaturas',
      corto: 'Asignaturas',
      conteo: materias.length,
      estado: materias.length > 0 ? 'ok' : 'pendiente',
      ayuda: 'Revisa o agrega las asignaturas disponibles. Puedes usar el catálogo precargado y añadir talleres propios.',
    },
    {
      id: 'profesores',
      num: 3,
      titulo: 'Docentes y Contratos',
      corto: 'Docentes',
      conteo: profesores.length,
      estado: profesores.length === 0 ? 'pendiente' : profsSobreasignados.length > 0 ? 'alerta' : 'ok',
      ayuda: 'Registra a los profesores regulares y educadoras PIE con sus horas de contrato, disponibilidad y asistencia a Consejo.',
    },
    {
      id: 'cargas',
      num: 4,
      titulo: 'Cargas Académicas',
      corto: 'Cargas',
      conteo: cargas.length,
      estado: cargas.length > 0 ? 'ok' : 'pendiente',
      ayuda: 'Asigna qué profesor dicta cada asignatura en cada curso, cuántos bloques semanales tiene y si requiere co-docencia PIE.',
    },
    {
      id: 'especiales',
      num: 5,
      titulo: 'Electivos y Colaborativo PIE',
      corto: 'Electivos & PIE',
      opcional: true,
      conteo: bandas.length + grupos.length,
      estado: 'opcional',
      ayuda: 'Opcional: configura bandas simultáneas de electivos para 3° y 4° Medio y reuniones colaborativas Decreto 170.',
    },
    {
      id: 'generar',
      num: 6,
      titulo: 'Revisar y Generar Horario',
      corto: 'Generar',
      estado: listoParaGenerar && profsSobreasignados.length === 0 ? 'ok' : listoParaGenerar ? 'alerta' : 'pendiente',
      ayuda: 'Verifica el semáforo de tu configuración y ejecuta el motor de optimización para crear el horario escolar.',
    },
  ];

  const pasoIdx = pasosFlujo.findIndex((p) => p.id === tabActiva);
  const pasoActual = pasosFlujo[pasoIdx] || pasosFlujo[0];

  const irAPaso = (paso: PasoFlujo) => {
    if (onCambiarSeccion) {
      onCambiarSeccion(paso);
    } else {
      setTabInterna(paso);
    }
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Reportar conteos actualizados al Sidebar del App Shell
  useEffect(() => {
    if (!onResumenCambio) return;
    onResumenCambio({
      cursos: cursos.length,
      materias: materias.length,
      profesores: profesores.length,
      profsSobreasignados: profsSobreasignados.length,
      cargas: cargas.length,
      especiales: bandas.length + grupos.length,
    });
  }, [
    onResumenCambio,
    cursos.length,
    materias.length,
    profesores.length,
    profsSobreasignados.length,
    cargas.length,
    bandas.length,
    grupos.length,
  ]);

  const handleConfirmarSeedDemo = () => {
    setMostrarUtilidades(false);
    solicitarConfirmacion(
      'Cargar Colegio Demo A-Lafken',
      'Esto reemplazará o inicializará la base de datos actual con el colegio de demostración completo. ¿Deseas continuar?',
      async () => {
        await onSeedDemo();
        await cargarTodo();
      },
      'warning',
      'Sí, cargar demo'
    );
  };

  return (
    <div className={modoShell ? 'w-full p-4 md:p-6 space-y-5' : 'w-full max-w-[98%] mx-auto p-4 md:p-6 space-y-5'}>
      {/* Banner Superior + Stepper solo en modo standalone (oculto cuando navega desde el Sidebar Shell) */}
      {!modoShell && (
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-5 md:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-bold text-sm shadow-xs">
                1-6
              </div>
              <div>
                <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
                  Asistente de Configuración Escolar
                </h1>
                <p className="text-xs sm:text-sm text-slate-500">
                  Sigue los pasos en orden para configurar tu colegio y generar el horario sin topes.
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onAbrirModoPlanilla && (
              <button
                onClick={onAbrirModoPlanilla}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl transition-all cursor-pointer"
                title="Abrir vista de edición masiva tipo planilla Excel"
              >
                <span>📝</span>
                <span>Modo Planilla Masiva</span>
              </button>
            )}

            {/* Menú desplegable de Utilidades (evita ruido visual y clics accidentales en Demo) */}
            <div className="relative">
              <button
                onClick={() => setMostrarUtilidades((prev) => !prev)}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-all cursor-pointer"
              >
                <span>🛠️</span>
                <span>Utilidades</span>
                <span className="text-[10px] text-slate-400">{mostrarUtilidades ? '▲' : '▼'}</span>
              </button>

              {mostrarUtilidades && (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-40">
                  <button
                    onClick={() => {
                      setMostrarUtilidades(false);
                      handleCompletarJec();
                    }}
                    disabled={isLoading || cargandoDatos}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-emerald-50 text-xs transition-colors flex flex-col gap-0.5 cursor-pointer disabled:opacity-50"
                  >
                    <span className="font-bold text-emerald-800">📚 Llenar Horas JEC Faltantes</span>
                    <span className="text-[11px] text-slate-500">Completa talleres JEC hasta la salida oficial de cada curso.</span>
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    onClick={handleConfirmarSeedDemo}
                    disabled={isLoading || cargandoDatos}
                    className="w-full text-left px-3.5 py-2.5 hover:bg-amber-50 text-xs transition-colors flex flex-col gap-0.5 cursor-pointer disabled:opacity-50"
                  >
                    <span className="font-bold text-slate-800">🏫 Cargar Colegio Demo</span>
                    <span className="text-[11px] text-slate-500">Reinicia la BD con datos de ejemplo completos.</span>
                  </button>
                </div>
              )}
            </div>

            {tabActiva !== 'generar' && (
              <button
                onClick={() => irAPaso('generar')}
                className="flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-sm transition-all cursor-pointer"
              >
                <span>🚀</span>
                <span>Ir a Generar</span>
              </button>
            )}
          </div>
        </div>

        {/* Stepper Interactivo Paso 1 → Paso 6 */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-2">
          {pasosFlujo.map((paso) => {
            const activo = tabActiva === paso.id;
            return (
              <button
                key={paso.id}
                onClick={() => irAPaso(paso.id)}
                className={`text-left p-3 rounded-xl border transition-all cursor-pointer flex flex-col justify-between gap-1.5 ${
                  activo
                    ? 'bg-indigo-50/90 border-indigo-500 ring-2 ring-indigo-500/20 shadow-xs'
                    : 'bg-slate-50/70 hover:bg-slate-100/80 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`w-6 h-6 rounded-full text-xs font-extrabold flex items-center justify-center shrink-0 ${
                      activo
                        ? 'bg-indigo-600 text-white'
                        : paso.estado === 'ok'
                        ? 'bg-emerald-100 text-emerald-800'
                        : paso.estado === 'alerta'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {paso.estado === 'ok' && !activo ? '✓' : paso.num}
                  </span>
                  {paso.opcional ? (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-slate-200/80 text-slate-600">
                      Opcional
                    </span>
                  ) : paso.estado === 'alerta' ? (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800">
                      Revisar
                    </span>
                  ) : paso.conteo !== undefined ? (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                      {paso.conteo}
                    </span>
                  ) : null}
                </div>
                <div>
                  <span className={`text-xs font-bold block leading-tight ${activo ? 'text-indigo-950' : 'text-slate-800'}`}>
                    {paso.corto}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Guía Contextual del Paso Actual */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-slate-50 border border-slate-200/90">
          <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm">
            <span className="px-2 py-0.5 rounded-md bg-indigo-600 text-white font-bold text-[11px] shrink-0">
              Paso {pasoActual.num} de 6
            </span>
            <span className="text-slate-700 font-medium">
              <strong className="text-slate-900">{pasoActual.titulo}:</strong> {pasoActual.ayuda}
            </span>
          </div>
          {pasoIdx < pasosFlujo.length - 1 && (
            <button
              onClick={() => irAPaso(pasosFlujo[pasoIdx + 1].id)}
              className="px-3 py-1.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer self-end sm:self-auto"
            >
              Siguiente: {pasosFlujo[pasoIdx + 1].corto} →
            </button>
          )}
        </div>
      </div>
      )}

      {/* Sub-selector limpio para el Paso 5 (Electivos y Trabajo Colaborativo PIE) */}
      {tabActiva === 'especiales' && (
        <div data-tour="especiales-tabs" className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setSubEspecial('electivos')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                subEspecial === 'electivos'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <span>🎓 Bandas Electivas (3° y 4° Medio)</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${subEspecial === 'electivos' ? 'bg-white/20 text-white' : 'bg-white text-slate-700'}`}>
                {bandas.length}
              </span>
            </button>
            <button
              onClick={() => setSubEspecial('colaborativo')}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-2 ${
                subEspecial === 'colaborativo'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <span>🤝 Trabajo Colaborativo (Decreto 170)</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${subEspecial === 'colaborativo' ? 'bg-white/20 text-white' : 'bg-white text-slate-700'}`}>
                {grupos.length}
              </span>
            </button>
          </div>
          <span className="text-[11px] text-slate-500 font-medium">
            Si tu colegio no usa electivos o grupos colaborativos, puedes saltar directo al Paso 6.
          </span>
        </div>
      )}

      {/* ============================================================== */}
      {/* 1. PESTAÑA: ASIGNACIONES ACADÉMICAS & CO-DOCENCIA */}
      {/* ============================================================== */}
      {tabActiva === 'cargas' && (
        <div className="space-y-5">
          {/* Selector Visual de Avance por Curso (clic filtra y pre-selecciona el curso en el formulario) */}
          <div data-tour="cargas-avance" className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Avance de Bloques por Curso
                </h3>
                <p className="text-[11px] text-slate-500">
                  Haz clic en un curso para ver solo sus asignaturas y pre-seleccionarlo en el formulario de la izquierda.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {filtroCargaCursoId && (
                  <button
                    type="button"
                    onClick={() => setFiltroCargaCursoId('')}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                  >
                    Ver todos los cursos
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCompletarJec}
                  disabled={isLoading || cargandoDatos}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 cursor-pointer disabled:opacity-50"
                  title="Rellena automáticamente los bloques JEC faltantes hasta la hora de salida oficial"
                >
                  📚 Completar horas JEC faltantes
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8 gap-2">
              {[...cursos]
                .sort((a, b) => getOrdenEscolar(a.nombre) - getOrdenEscolar(b.nombre))
                .map((c) => {
                  const asignados = bloquesAsignadosPorCurso[c.id] || 0;
                  const capacidad = getCapacidadCurso(c);
                  const pct = Math.min(100, Math.round((asignados / Math.max(1, capacidad)) * 100));
                  const seleccionado = String(c.id) === String(filtroCargaCursoId);
                  const excedido = asignados > capacidad;
                  const completo = asignados === capacidad;

                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        if (seleccionado) {
                          setFiltroCargaCursoId('');
                        } else {
                          setFiltroCargaCursoId(String(c.id));
                          setCargaCursoId(String(c.id));
                        }
                      }}
                      className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                        seleccionado
                          ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-500/20 shadow-xs'
                          : excedido
                          ? 'bg-rose-50/50 border-rose-200 hover:border-rose-400'
                          : completo
                          ? 'bg-emerald-50/40 border-emerald-200 hover:border-emerald-400'
                          : 'bg-slate-50/70 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-slate-900 truncate">{c.nombre}</span>
                        <span
                          className={`text-[10px] font-extrabold shrink-0 ${
                            excedido
                              ? 'text-rose-700'
                              : completo
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {asignados}/{capacidad}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            excedido
                              ? 'bg-rose-500'
                              : completo
                              ? 'bg-emerald-500'
                              : 'bg-amber-500'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div data-tour="cargas-form" className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 h-fit space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Nueva Carga de Materia</h3>
              <p className="text-xs text-slate-500">
                Define las horas totales para el curso y desglosa cuántas son con Co-Docencia o Aula de Recursos.
              </p>
            </div>

            <form onSubmit={handleCrearCarga} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Curso Destino *</label>
                <select
                  value={cargaCursoId}
                  onChange={(e) => setCargaCursoId(e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 focus:ring-2 focus:ring-indigo-500 focus:outline-none"
                  required
                >
                  <option value="">-- Selecciona curso (Básica / Media / EPJA) --</option>
                  {cursos.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre} ({c.nivel})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-xs font-semibold text-slate-700">Asignatura *</label>
                  <button
                    type="button"
                    onClick={() => setModoManualAsignatura(!modoManualAsignatura)}
                    className="text-[10px] font-bold text-indigo-600 hover:underline"
                  >
                    {modoManualAsignatura ? 'Elegir del catálogo' : '+ Nombre manual'}
                  </button>
                </div>
                {modoManualAsignatura ? (
                  <input
                    type="text"
                    placeholder="Ej: Matemáticas Instrumental..."
                    value={cargaAsignaturaManual}
                    onChange={(e) => setCargaAsignaturaManual(e.target.value)}
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800"
                    required
                  />
                ) : (
                  <select
                    value={cargaMateriaId}
                    onChange={(e) => setCargaMateriaId(e.target.value)}
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800"
                    required
                  >
                    <option value="">-- Seleccionar materia --</option>
                    {materias.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nombre} ({m.area})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Profesor Titular / Profe Jefe *
                </label>
                <select
                  value={cargaProfRegularId}
                  onChange={(e) => setCargaProfRegularId(e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800"
                  required
                >
                  <option value="">-- Seleccionar docente titular --</option>
                  <optgroup label="Docentes Regulares">
                    {profesores
                      .filter((p) => p.tipo === 'Regular')
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.nombre} ({p.horas_contrato}h contrato)
                        </option>
                      ))}
                  </optgroup>
                  {profesores.some((p) => p.tipo === 'PIE') && (
                    <optgroup label="Docentes PIE (Jefatura / Titular)">
                      {profesores
                        .filter((p) => p.tipo === 'PIE')
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nombre} [PIE] ({p.horas_contrato}h contrato)
                          </option>
                        ))}
                    </optgroup>
                  )}
                </select>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-xs font-semibold text-slate-700">
                    Bloques Semanales (45 min c/u)
                  </label>
                  <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                    Total: {cargaBloquesTotales} blq = {formatearBloquesACronologico(cargaBloquesTotales)}
                  </span>
                </div>
                <input
                  type="number"
                  min={1}
                  max={14}
                  value={cargaBloquesTotales}
                  onChange={(e) => setCargaBloquesTotales(Number(e.target.value))}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 font-bold"
                  required
                />
                <span className="text-[10px] text-slate-400 mt-0.5 block">
                  1 bloque = 45m · 2 blq = 1h 30m · 4 blq = 3h 00m · 6 blq = 4h 30m · 8 blq = 6h 00m
                </span>
              </div>

              {/* Toggle PIE */}
              <div className="pt-2 border-t border-slate-100">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tieneApoyoPie}
                    onChange={(e) => setTieneApoyoPie(e.target.checked)}
                    className="w-4 h-4 text-purple-600 rounded focus:ring-purple-500"
                  />
                  <span className="text-xs font-bold text-purple-900">
                    Incluye Co-Docencia PIE / Aula de Recursos
                  </span>
                </label>
              </div>

              {tieneApoyoPie && (
                <div className="p-3 bg-purple-50/70 rounded-xl border border-purple-200 space-y-3">
                  <div>
                    <label className="block text-[11px] font-bold text-purple-950 mb-1">Educador/a PIE *</label>
                    <select
                      value={cargaProfPieId}
                      onChange={(e) => setCargaProfPieId(e.target.value)}
                      className="w-full text-xs bg-white border border-purple-300 rounded-lg px-2.5 py-1.5 text-purple-950 font-semibold"
                      required
                    >
                      <option value="">-- Seleccionar educador PIE --</option>
                      {profesores
                        .filter((p) => p.tipo === 'PIE')
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nombre}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-purple-900 mb-0.5">
                        Co-Docencia (Aula)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={cargaBloquesTotales}
                        value={cargaBloquesCoDocencia}
                        onChange={(e) => setCargaBloquesCoDocencia(Number(e.target.value))}
                        className="w-full text-xs bg-white border border-purple-300 rounded-lg p-1.5 text-center font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-purple-900 mb-0.5">
                        Aula de Recursos (AR)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={6}
                        value={cargaBloquesAR}
                        onChange={(e) => setCargaBloquesAR(Number(e.target.value))}
                        className="w-full text-xs bg-white border border-purple-300 rounded-lg p-1.5 text-center font-bold"
                      />
                    </div>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={cargandoDatos}
                className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow transition-all"
              >
                + Guardar Asignación
              </button>
            </form>
          </div>

          {/* Tabla de Cargas */}
          <div data-tour="cargas-lista" className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-4 border-b border-slate-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Asignaciones Académicas Registradas ({cargasFiltradas.length} de {cargas.length})
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Desglose de horas regulares, co-docencia sincrónica y Aula de Recursos (AR).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Buscar asignatura, curso o docente..."
                    value={busquedaCargas}
                    onChange={(e) => setBusquedaCargas(e.target.value)}
                    className="text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 w-60 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {(busquedaCargas || filtroCargaCursoId || filtroCargaProfId || filtroCargaPie !== 'TODOS') && (
                    <button
                      type="button"
                      onClick={() => {
                        setBusquedaCargas('');
                        setFiltroCargaCursoId('');
                        setFiltroCargaProfId('');
                        setFiltroCargaPie('TODOS');
                      }}
                      className="px-2.5 py-1.5 text-[11px] font-bold rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200"
                    >
                      ✕ Limpiar
                    </button>
                  )}
                </div>
              </div>

              {/* Barra de Filtros y Ordenamiento */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
                <select
                  value={filtroCargaCursoId}
                  onChange={(e) => setFiltroCargaCursoId(e.target.value)}
                  className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-slate-800 font-medium"
                >
                  <option value="">Todos los cursos</option>
                  {[...cursos]
                    .sort((a, b) => getOrdenEscolar(a.nombre) - getOrdenEscolar(b.nombre))
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre} ({c.nivel})
                      </option>
                    ))}
                </select>

                <select
                  value={filtroCargaProfId}
                  onChange={(e) => setFiltroCargaProfId(e.target.value)}
                  className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-slate-800 font-medium max-w-52"
                >
                  <option value="">Todos los docentes</option>
                  {[...profesores]
                    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre} ({p.tipo})
                      </option>
                    ))}
                </select>

                <select
                  value={filtroCargaPie}
                  onChange={(e) => setFiltroCargaPie(e.target.value as any)}
                  className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-slate-800 font-medium"
                >
                  <option value="TODOS">Con y Sin PIE</option>
                  <option value="CON_PIE">Solo con apoyo PIE</option>
                  <option value="SIN_PIE">Solo aula regular</option>
                </select>

                <div className="flex items-center gap-1.5 ml-auto">
                  <span className="text-[11px] font-bold text-indigo-700">⇅ Ordenar:</span>
                  <select
                    value={ordenCargas}
                    onChange={(e) => setOrdenCargas(e.target.value as any)}
                    className="bg-indigo-50/70 border border-indigo-300 rounded-xl px-2.5 py-1.5 text-indigo-950 font-bold"
                  >
                    <option value="curso_asc">Curso (Pre-Kínder → 4° Medio)</option>
                    <option value="asignatura_asc">Asignatura (A → Z)</option>
                    <option value="profesor_asc">Docente Titular (A → Z)</option>
                    <option value="horas_desc">Horas (Mayor a menor)</option>
                    <option value="horas_asc">Horas (Menor a mayor)</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto max-h-[70vh]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold uppercase text-[10px]">
                    <th className="py-2.5 px-3">Curso</th>
                    <th className="py-2.5 px-3">Asignatura</th>
                    <th className="py-2.5 px-3 text-center min-w-[90px]">Total</th>
                    <th className="py-2.5 px-3 text-center min-w-[95px]">Co-Docencia</th>
                    <th className="py-2.5 px-3 text-center min-w-[95px]">Aula Rec.</th>
                    <th className="py-2.5 px-3">Docentes Asignados</th>
                    <th className="py-2.5 px-3 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {cargasFiltradas.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No hay asignaciones que coincidan con el filtro actual.
                      </td>
                    </tr>
                  ) : (
                    cargasFiltradas.map((cg) => {
                      const editando = editandoCargaId === cg.id && editCargaForm;
                      if (editando) {
                        return (
                          <tr key={cg.id} className="bg-indigo-50/70">
                            <td className="py-2.5 px-2 font-bold text-slate-800">
                              {cg.curso?.nombre}
                              <span className="block text-[10px] font-normal text-slate-500">{cg.curso?.nivel}</span>
                            </td>
                            <td className="py-2.5 px-2">
                              <input
                                type="text"
                                value={editCargaForm.asignatura}
                                onChange={(e) => setEditCargaForm({ ...editCargaForm, asignatura: e.target.value })}
                                className="w-full text-xs bg-white border border-indigo-300 rounded-lg px-2 py-1 font-semibold text-slate-900"
                              />
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <input
                                type="number"
                                min={1}
                                max={14}
                                value={editCargaForm.bloques_totales}
                                onChange={(e) =>
                                  setEditCargaForm({ ...editCargaForm, bloques_totales: Number(e.target.value) })
                                }
                                className="w-16 text-xs text-center bg-white border border-indigo-300 rounded-lg py-1 font-bold"
                              />
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <input
                                type="number"
                                min={0}
                                max={editCargaForm.bloques_totales}
                                disabled={!editCargaForm.profesor_pie_id}
                                value={editCargaForm.bloques_co_docencia}
                                onChange={(e) =>
                                  setEditCargaForm({ ...editCargaForm, bloques_co_docencia: Number(e.target.value) })
                                }
                                className="w-14 text-xs text-center bg-white border border-purple-300 rounded-lg py-1 font-bold disabled:opacity-40"
                              />
                            </td>
                            <td className="py-2.5 px-2 text-center">
                              <input
                                type="number"
                                min={0}
                                max={6}
                                disabled={!editCargaForm.profesor_pie_id}
                                value={editCargaForm.bloques_aula_recursos}
                                onChange={(e) =>
                                  setEditCargaForm({ ...editCargaForm, bloques_aula_recursos: Number(e.target.value) })
                                }
                                className="w-14 text-xs text-center bg-white border border-emerald-300 rounded-lg py-1 font-bold disabled:opacity-40"
                              />
                            </td>
                            <td className="py-2.5 px-2 space-y-1.5">
                              <select
                                value={editCargaForm.profesor_regular_id}
                                onChange={(e) =>
                                  setEditCargaForm({ ...editCargaForm, profesor_regular_id: Number(e.target.value) })
                                }
                                className="w-full text-[11px] bg-white border border-slate-300 rounded-lg px-2 py-1 font-semibold"
                              >
                                <optgroup label="Docentes Regulares">
                                  {profesores
                                    .filter((p) => p.tipo === 'Regular')
                                    .map((p) => (
                                      <option key={p.id} value={p.id}>
                                        {p.nombre}
                                      </option>
                                    ))}
                                </optgroup>
                                {profesores.some((p) => p.tipo === 'PIE') && (
                                  <optgroup label="Docentes PIE (Jefatura / Titular)">
                                    {profesores
                                      .filter((p) => p.tipo === 'PIE')
                                      .map((p) => (
                                        <option key={p.id} value={p.id}>
                                          {p.nombre} [PIE]
                                        </option>
                                      ))}
                                  </optgroup>
                                )}
                              </select>
                              <select
                                value={editCargaForm.profesor_pie_id ?? ''}
                                onChange={(e) =>
                                  setEditCargaForm({
                                    ...editCargaForm,
                                    profesor_pie_id: e.target.value ? Number(e.target.value) : null,
                                  })
                                }
                                className="w-full text-[11px] bg-purple-50 border border-purple-300 rounded-lg px-2 py-1 font-semibold text-purple-950"
                              >
                                <option value="">Sin apoyo PIE</option>
                                {profesores
                                  .filter((p) => p.tipo === 'PIE')
                                  .map((p) => (
                                    <option key={p.id} value={p.id}>
                                      PIE: {p.nombre}
                                    </option>
                                  ))}
                              </select>
                            </td>
                            <td className="py-2.5 px-2 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={guardandoCargaEdit}
                                  onClick={() => handleGuardarEdicionCarga(cg.id)}
                                  className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
                                  title="Guardar cambios"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditandoCargaId(null);
                                    setEditCargaForm(null);
                                  }}
                                  className="p-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 cursor-pointer"
                                  title="Cancelar"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      }

                      return (
                        <tr key={cg.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-2.5 px-3 font-bold text-slate-800">
                            {cg.curso?.nombre}
                            <span className="block text-[10px] font-normal text-slate-500">{cg.curso?.nivel}</span>
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-slate-900">{cg.asignatura}</td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            <span className="inline-block font-bold text-slate-800 bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-200">
                              {cg.bloques_totales} blq
                            </span>
                            <span className="block text-[10px] font-semibold text-indigo-700 mt-0.5">
                              {formatearBloquesACronologico(cg.bloques_totales)}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            {cg.bloques_co_docencia > 0 ? (
                              <div className="inline-flex flex-col items-center">
                                <span className="font-bold text-purple-900 bg-purple-100/90 px-2.5 py-0.5 rounded-full border border-purple-300 shadow-2xs">
                                  Co-doc: {cg.bloques_co_docencia} blq
                                </span>
                                <span className="text-[10px] font-semibold text-purple-700 mt-0.5">
                                  {formatearBloquesACronologico(cg.bloques_co_docencia)}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-300 font-medium">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-center whitespace-nowrap">
                            {cg.bloques_aula_recursos > 0 ? (
                              <div className="inline-flex flex-col items-center">
                                <span className="font-bold text-emerald-900 bg-emerald-100/90 px-2.5 py-0.5 rounded-full border border-emerald-300 shadow-2xs">
                                  AR: {cg.bloques_aula_recursos} blq
                                </span>
                                <span className="text-[10px] font-semibold text-emerald-700 mt-0.5">
                                  {formatearBloquesACronologico(cg.bloques_aula_recursos)}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-300 font-medium">—</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 space-y-1">
                            <div className="font-medium text-slate-900 flex items-center gap-1.5">
                              <span className="truncate">{cg.profesor_regular?.nombre}</span>
                            </div>
                            {cg.profesor_pie && (
                              <div className="text-[11px] text-purple-900 font-bold bg-purple-50/80 px-2 py-0.5 rounded-lg border border-purple-200/80 flex items-center gap-1.5">
                                <span className="truncate">PIE: {cg.profesor_pie?.nombre}</span>
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleIniciarEdicionCarga(cg)}
                                className="p-1.5 rounded-lg text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 transition-colors cursor-pointer"
                                title="Editar esta carga horaria"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleEliminarCarga(cg.id)}
                                className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                                title="Eliminar asignación"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* 2. PESTAÑA: BANDAS DE ELECTIVOS SIMULTÁNEOS (3° Y 4° MEDIO) */}
      {/* ============================================================== */}
      {tabActiva === 'especiales' && subEspecial === 'electivos' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div data-tour="electivos-form" className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 h-fit space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {editandoBandaId ? 'Editar Banda de Electivos' : 'Nueva Banda de Electivos'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {editandoBandaId
                      ? 'Modifica el nombre, bloques, cursos o los electivos y docentes en paralelo.'
                      : 'Los cursos seleccionados congelan sus clases regulares y se dividen en electivos simultáneos en el mismo horario.'}
                  </p>
                </div>
                {editandoBandaId && (
                  <button
                    type="button"
                    onClick={handleCancelarEdicionBanda}
                    className="shrink-0 text-xs font-semibold px-2.5 py-1 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                  >
                    ✕ Cancelar
                  </button>
                )}
              </div>
            </div>

            <form onSubmit={handleCrearBanda} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nombre de la Banda *</label>
                <input
                  type="text"
                  placeholder="Ej: Banda Plan Diferenciado 3° y 4° Medio"
                  value={bandaNombre}
                  onChange={(e) => setBandaNombre(e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bloques Semanales</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={bandaBloques}
                    onChange={(e) => setBandaBloques(Number(e.target.value))}
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 font-bold"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Preferencia Horaria</label>
                  <select
                    value={bandaPreferencia}
                    onChange={(e) => setBandaPreferencia(e.target.value as any)}
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 font-semibold"
                  >
                    <option value="PRIMERA_HORA">Primera hora (Mañana)</option>
                    <option value="ULTIMA_HORA">Última hora (13:55 - 16:10)</option>
                    <option value="LIBRE">Libre</option>
                  </select>
                </div>
              </div>

              <div data-tour="electivos-distribucion">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Distribución en Días (Bloques seguidos por sesión)
                </label>
                <select
                  value={bandaBloquesPorDia}
                  onChange={(e) => setBandaBloquesPorDia(Number(e.target.value) as 2 | 3)}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 font-semibold"
                >
                  <option value={2}>
                    En {Math.ceil(bandaBloques / 2)} día(s) · 2 bloques seguidos/día (90 min)
                  </option>
                  <option value={3}>
                    En {Math.ceil(bandaBloques / 3)} día(s) · 3 bloques seguidos/día (135 min · ej. 13:55 - 16:10)
                  </option>
                </select>
                <span className="text-[10px] text-slate-500 mt-0.5 block">
                  Con 6 bloques semanales: 3 días × 2 blq (estándar) o 2 días × 3 blq (intensivo tarde 13:55–16:10).
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Cursos Participantes (Media Diurna o EPJA Vespertina) *
                </label>
                <div className="space-y-1.5 p-3 bg-slate-50 rounded-xl border border-slate-200 max-h-44 overflow-y-auto">
                  {cursos
                    .filter((c) => c.nivel === 'Media' || c.nivel === 'EPJA')
                    .map((c) => {
                      const isSelected = bandaCursosIds.includes(c.id);
                      const esEpja = c.nivel === 'EPJA';
                      return (
                        <label
                          key={c.id}
                          className="flex items-center justify-between gap-2 text-xs font-medium text-slate-800 cursor-pointer"
                        >
                          <span className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  // Mantener coherencia de jornada: no mezclar Media diurna con EPJA vespertina en la misma banda
                                  const compatibles = bandaCursosIds.filter((id) => {
                                    const cur = cursos.find((x) => x.id === id);
                                    return cur ? (cur.nivel === 'EPJA') === esEpja : false;
                                  });
                                  setBandaCursosIds([...compatibles, c.id]);
                                  if (esEpja && !editandoBandaId && bandaBloques === 6) {
                                    setBandaBloques(2);
                                    setBandaBloquesPorDia(2);
                                  }
                                } else {
                                  setBandaCursosIds(bandaCursosIds.filter((id) => id !== c.id));
                                }
                              }}
                              className="w-4 h-4 text-indigo-600 rounded"
                            />
                            <span>{c.nombre}</span>
                          </span>
                          <span
                            className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                              esEpja
                                ? 'bg-violet-100 text-violet-800'
                                : 'bg-indigo-50 text-indigo-700'
                            }`}
                          >
                            {esEpja ? 'EPJA 90 min' : 'Media'}
                          </span>
                        </label>
                      );
                    })}
                </div>
                {bandaCursosIds.some((id) => cursos.find((x) => x.id === id)?.nivel === 'EPJA') && (
                  <p className="mt-1.5 text-[11px] font-semibold text-violet-900 bg-violet-50 border border-violet-200 rounded-lg px-2.5 py-1.5 leading-snug">
                    🌙 <strong>Electivo EPJA Vespertino:</strong> {bandaBloques} hora(s) pedagógica(s) (45 min) ={' '}
                    <strong>{Math.max(1, Math.ceil(bandaBloques / 2))} bloque(s) EPJA de 90 min</strong> por semana
                    (17:00–21:50) en simultáneo para los niveles seleccionados.
                  </p>
                )}
              </div>

              {/* Items de Electivo (Asignaturas en paralelo) */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-bold text-slate-800">
                    Oferta de Electivos en Paralelo ({bandaItems.length})
                  </label>
                  <button
                    type="button"
                    onClick={handleAddItemBanda}
                    className="text-[10px] font-bold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded-lg"
                  >
                    + Añadir Asignatura
                  </button>
                </div>

                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {bandaItems.map((item, idx) => (
                    <div key={idx} className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5">
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-bold text-indigo-900">Electivo {idx + 1}</span>
                        {bandaItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItemBanda(idx)}
                            className="text-[10px] text-rose-500 hover:text-rose-700 cursor-pointer"
                          >
                            ✕ Quitar
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        placeholder="Ej: Biología Celular, Taller Literatura..."
                        value={item.asignatura}
                        onChange={(e) => {
                          const updated = [...bandaItems];
                          updated[idx].asignatura = e.target.value;
                          setBandaItems(updated);
                        }}
                        className="w-full text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-800"
                        required
                      />
                      <input
                        type="text"
                        placeholder="Espacio / Sala (ej: Lab. Ciencias, Taller Artes...)"
                        value={item.sala || ''}
                        onChange={(e) => {
                          const updated = [...bandaItems];
                          updated[idx].sala = e.target.value;
                          setBandaItems(updated);
                        }}
                        className="w-full text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-800"
                      />
                      <select
                        value={item.profesor_id}
                        onChange={(e) => {
                          const updated = [...bandaItems];
                          updated[idx].profesor_id = Number(e.target.value);
                          setBandaItems(updated);
                        }}
                        className="w-full text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-slate-800"
                        required
                      >
                        <option value={0}>-- Selecciona docente especialista --</option>
                        {profesores.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.nombre} ({p.tipo})
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={cargandoDatos}
                className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow transition-all cursor-pointer"
              >
                {editandoBandaId ? 'Guardar Cambios de la Banda' : '+ Crear Banda de Electivos'}
              </button>
            </form>
          </div>

          {/* Listado de Bandas */}
          <div data-tour="electivos-lista" className="lg:col-span-2 space-y-4">
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
              <h3 className="font-bold text-slate-900 text-sm">
                Bandas de Electivos Configuradas ({bandas.length})
              </h3>
              <p className="text-xs text-slate-500">
                El solver de OR-Tools programará estas asignaturas en el mismo bloque exacto, garantizando que los cursos seleccionados coincidan sin interferencias de clases regulares.
              </p>
            </div>

            {bandas.length === 0 ? (
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 text-center text-slate-400 text-xs">
                No hay bandas electivas configuradas. Puedes crear una o pulsar 'Cargar Colegio Demo'.
              </div>
            ) : (
              bandas.map((b) => (
                <div
                  key={b.id}
                  className={`bg-white rounded-2xl shadow-sm border p-5 space-y-4 transition-all ${
                    editandoBandaId === b.id
                      ? 'border-indigo-500 ring-2 ring-indigo-200'
                      : 'border-indigo-200'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <div className="flex items-center gap-2">
                        
                        <h4 className="font-bold text-slate-900 text-sm">{b.nombre}</h4>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-300">
                          {b.bloques_semanales} bloques / semana
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        Cursos vinculados:{' '}
                        <span className="font-bold text-slate-800">
                          {b.cursos?.map((c) => c.nombre).join(' y ') || 'Sin cursos'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={b.preferencia_horario}
                        onChange={(e) =>
                          handleActualizarConfigBanda(
                            b,
                            e.target.value as 'PRIMERA_HORA' | 'ULTIMA_HORA' | 'LIBRE',
                            (b.bloques_por_dia === 3 ? 3 : 2)
                          )
                        }
                        title="Cambiar franja horaria preferida de esta banda"
                        className="text-[11px] px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-900 border border-amber-200 font-bold cursor-pointer"
                      >
                        <option value="PRIMERA_HORA">Primera hora (Mañana)</option>
                        <option value="ULTIMA_HORA">Última hora (13:55 - 16:10)</option>
                        <option value="LIBRE">Horario Libre</option>
                      </select>

                      <select
                        value={b.bloques_por_dia === 3 ? 3 : 2}
                        onChange={(e) =>
                          handleActualizarConfigBanda(
                            b,
                            b.preferencia_horario,
                            Number(e.target.value) as 2 | 3
                          )
                        }
                        title="Elegir si esta banda se distribuye en sesiones de 2 bloques o 3 bloques seguidos por día"
                        className="text-[11px] px-2.5 py-1.5 rounded-lg bg-indigo-50 text-indigo-900 border border-indigo-200 font-bold cursor-pointer"
                      >
                        <option value={2}>
                          {Math.ceil((b.bloques_semanales || 6) / 2)} días (2 blq/día)
                        </option>
                        <option value={3}>
                          {Math.ceil((b.bloques_semanales || 6) / 3)} días (3 blq seguidos/día)
                        </option>
                      </select>

                      <button
                        type="button"
                        onClick={() => handleIniciarEdicionBanda(b)}
                        className="text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer text-xs font-bold"
                        title="Editar nombre, bloques, cursos y asignaturas de esta banda"
                      >
                        Editar
                      </button>

                      <button
                        type="button"
                        onClick={() => handleEliminarBanda(b.id)}
                        className="text-rose-600 hover:text-rose-800 hover:bg-rose-50 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer text-xs font-semibold"
                        title="Eliminar banda electiva"
                      >
                        Eliminar
                      </button>
                    </div>
                  </div>

                  {/* Asignaturas en paralelo */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold text-slate-700 uppercase">
                      Asignaturas Electivas Simultáneas:
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {b.items?.map((it) => (
                        <div
                          key={it.id}
                          className="p-3 bg-indigo-50 rounded-xl border border-indigo-100"
                        >
                          <div className="font-bold text-xs text-indigo-950 truncate">{it.asignatura}</div>
                          {it.sala && (
                            <div className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-indigo-900 bg-white/95 border border-indigo-200 px-2 py-0.5 rounded shadow-2xs">
                              <span>Sala:</span> {it.sala}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-600 mt-1 truncate">
                            {it.profesor?.nombre || `Profesor ID ${it.profesor_id}`}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* 3. PESTAÑA: GRUPOS DE TRABAJO COLABORATIVO (DECRETO 170) */}
      {/* ============================================================== */}
      {tabActiva === 'especiales' && subEspecial === 'colaborativo' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 h-fit space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  {editandoGrupoId ? 'Editar Equipo Colaborativo' : 'Nuevo Equipo Colaborativo'}
                </h3>
                <p className="text-xs text-slate-500">
                  {editandoGrupoId
                    ? 'Modifica el nombre, bloques, sala de reunión o docentes miembros.'
                    : 'Planificación conjunta Decreto 170. El solver reunirá a todos los profesores miembros en el mismo bloque sin alumnos ni topes.'}
                </p>
              </div>
              {editandoGrupoId && (
                <button
                  type="button"
                  onClick={handleCancelarEdicionGrupo}
                  className="text-xs font-semibold px-2.5 py-1 text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                >
                  ✕ Cancelar
                </button>
              )}
            </div>

            <form onSubmit={handleGuardarGrupo} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nombre del Equipo *</label>
                <input
                  type="text"
                  placeholder="Ej: Equipo Colaborativo PIE y Asignaturas Media"
                  value={grupoNombre}
                  onChange={(e) => setGrupoNombre(e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Bloques Semanales</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={grupoBloques}
                  onChange={(e) => setGrupoBloques(Number(e.target.value))}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-800 font-bold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Espacio / Sala de Reunión *</label>
                <input
                  type="text"
                  placeholder="Ej: Sala de Profesores, Sala UTP, Biblioteca CRA..."
                  value={grupoSala}
                  onChange={(e) => setGrupoSala(e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Docentes Convocados a Coincidir (Mínimo 2) *
                </label>
                <div className="space-y-2 p-3 bg-slate-50 rounded-lg border border-slate-200 max-h-56 overflow-y-auto">
                  {profesores.map((p) => {
                    const isSelected = grupoProfesoresIds.includes(p.id);
                    return (
                      <label key={p.id} className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setGrupoProfesoresIds([...grupoProfesoresIds, p.id]);
                            } else {
                              setGrupoProfesoresIds(grupoProfesoresIds.filter((id) => id !== p.id));
                            }
                          }}
                          className="w-4 h-4 text-indigo-600 rounded"
                        />
                        <span className="truncate">{p.nombre}</span>
                        <span
                          className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full ${
                            p.tipo === 'PIE' ? 'bg-purple-100 text-purple-800' : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {p.tipo}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="submit"
                  disabled={cargandoDatos}
                  className={`flex-1 py-2.5 px-4 text-white font-semibold rounded-lg text-sm shadow-sm transition-all cursor-pointer ${
                    editandoGrupoId
                      ? 'bg-indigo-600 hover:bg-indigo-700'
                      : 'bg-slate-900 hover:bg-slate-800'
                  }`}
                >
                  {editandoGrupoId ? 'Guardar Cambios del Equipo' : '+ Crear Equipo Colaborativo'}
                </button>
                {editandoGrupoId && (
                  <button
                    type="button"
                    onClick={handleCancelarEdicionGrupo}
                    className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-sm transition-colors cursor-pointer"
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </form>
          </div>

          {/* Listado de Grupos Colaborativos */}
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
              <h3 className="font-bold text-slate-900 text-sm">
                Equipos de Trabajo Colaborativo ({grupos.length})
              </h3>
              <p className="text-xs text-slate-500">
                Bloques de co-planificación docente sin alumnos protegidos por el Decreto 170.
              </p>
            </div>

            {grupos.length === 0 ? (
              <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-8 text-center text-slate-400 text-xs">
                No hay equipos colaborativos registrados. Crea uno o pulsa 'Cargar Colegio Demo'.
              </div>
            ) : (
              grupos.map((g) => {
                const estaEditandoEste = editandoGrupoId === g.id;

                return (
                  <div
                    key={g.id}
                    className={`bg-white rounded-xl shadow-sm p-5 space-y-3 transition-all border ${
                      estaEditandoEste
                        ? 'border-indigo-400 ring-2 ring-indigo-200 bg-indigo-50/20'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="font-bold text-slate-900 text-sm">{g.nombre}</h4>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-sky-100 text-sky-800 border border-sky-300">
                          {g.bloques_semanales} bloques semanales
                        </span>
                        {g.sala && (
                          <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-300">
                            Sala: {g.sala}
                          </span>
                        )}
                        {estaEditandoEste && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-600 text-white">
                            Editando ahora
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleIniciarEdicionGrupo(g)}
                          className={`text-xs font-semibold px-3 py-1.5 rounded-lg border transition-colors cursor-pointer ${
                            estaEditandoEste
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                          }`}
                          title="Editar nombre, bloques, sala o integrantes de este equipo"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEliminarGrupo(g.id)}
                          className="text-xs font-medium text-rose-600 hover:text-rose-800 hover:bg-rose-50 px-3 py-1.5 rounded-lg border border-slate-200 transition-colors cursor-pointer"
                          title="Eliminar grupo colaborativo"
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>

                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase block mb-1.5">
                        Profesores que coinciden simultáneamente ({g.profesores?.length || 0}):
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {g.profesores?.map((prof) => (
                          <div
                            key={prof.id}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-800 font-medium"
                          >
                            <span>{prof.nombre}</span>
                            <span
                              className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${
                                prof.tipo === 'PIE' ? 'bg-purple-100 text-purple-800' : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {prof.tipo}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* 4. PESTAÑA: PROFESORES Y DESGLOSE CONTRACTUAL EN TIEMPO REAL */}
      {/* ============================================================== */}
      {tabActiva === 'profesores' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div data-tour="docentes-form" className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 h-fit space-y-4">
            <div>
              <h3 className="text-base font-bold text-slate-900">Nuevo Docente</h3>
              <p className="text-xs text-slate-500">
                Ingresa los datos básicos; las horas no lectivas (Ley 20.903) se calculan automáticamente.
              </p>
            </div>

            <form onSubmit={handleCrearProfesor} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nombre Completo *</label>
                <input
                  type="text"
                  placeholder="Ej: Prof. Roberto Silva"
                  value={nuevoProfNombre}
                  onChange={(e) => setNuevoProfNombre(e.target.value)}
                  className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tipo de Profesor *</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setNuevoProfTipo('Regular')}
                    className={`py-2 px-3 text-xs font-bold rounded-xl border transition-all cursor-pointer ${nuevoProfTipo === 'Regular'
                        ? 'bg-blue-50 text-blue-800 border-blue-400 ring-2 ring-blue-200'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                  >
                    Regular
                  </button>
                  <button
                    type="button"
                    onClick={() => setNuevoProfTipo('PIE')}
                    className={`py-2 px-3 text-xs font-bold rounded-xl border transition-all cursor-pointer ${nuevoProfTipo === 'PIE'
                        ? 'bg-purple-50 text-purple-800 border-purple-400 ring-2 ring-purple-200'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                  >
                    PIE (Diferencial)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jornada *</label>
                  <select
                    value={nuevoProfJornada}
                    onChange={(e) => setNuevoProfJornada(e.target.value as any)}
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-slate-800 font-semibold"
                  >
                    <option value="COMPLETA">Completa (08:00 - 16:55)</option>
                    <option value="MAÑANA">Solo Mañana (08:00 - 13:10)</option>
                    <option value="TARDE">Solo Tarde (13:50 - 18:00)</option>
                    <option value="VESPERTINA">Vespertina EPJA (17:00 - 21:50)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Horas Contrato *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={44}
                    value={nuevoProfHoras}
                    onChange={(e) => handleCambiarHorasNuevoProf(Number(e.target.value))}
                    className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 font-bold"
                    required
                  />
                </div>
              </div>

              {/* Resumen automático 65/35 */}
              <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between text-[11px]">
                <span className="text-slate-600 font-medium">Referencia Ley 20.903 (65/35):</span>
                <span className="font-bold text-slate-800">
                  ~{Math.max(0, nuevoProfHoras - (nuevoProfLey + nuevoProfCoord + nuevoProfApod + nuevoProfTrabPed))}h aula ·{' '}
                  {nuevoProfLey + nuevoProfCoord + nuevoProfApod + nuevoProfTrabPed}h no lect.
                </span>
              </div>

              <label data-tour="docentes-consejo" className="flex items-start gap-2.5 cursor-pointer bg-indigo-50/80 border border-indigo-200/90 p-2.5 rounded-xl text-xs font-semibold text-slate-800">
                <input
                  type="checkbox"
                  checked={nuevoProfAsisteConsejo}
                  onChange={(e) => setNuevoProfAsisteConsejo(e.target.checked)}
                  className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                />
                <div>
                  <span className="block font-bold text-indigo-950">Asiste a Consejo de Profesores (Martes 16:30)</span>
                  <span className="text-[11px] text-slate-600 font-normal leading-tight block mt-0.5">
                    Desmarca si este docente está exento de consejo.
                  </span>
                </div>
              </label>

              {/* Acordeón colapsable de Ajustes Avanzados */}
              <div data-tour="docentes-avanzado" className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50/50">
                <button
                  type="button"
                  onClick={() => setMostrarAvanzadoProf((prev) => !prev)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700 hover:bg-slate-100/80 transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <span>⚙️</span>
                    <span>Ajustes Avanzados (Disponibilidad, Ley 20.903 y EPJA)</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {bloqueosNuevoProfCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-rose-100 text-rose-700 font-bold">
                        {bloqueosNuevoProfCount} bloq.
                      </span>
                    )}
                    {nuevoProfBeneficioEpja && (
                      <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-800 font-bold">
                        EPJA
                      </span>
                    )}
                    <span className="text-slate-400 text-[10px]">{mostrarAvanzadoProf ? '▲' : '▼'}</span>
                  </span>
                </button>

                {mostrarAvanzadoProf && (
                  <div className="p-3.5 border-t border-slate-200 bg-white space-y-4">
                    {/* Selector visual clickeable de disponibilidad */}
                    <SelectorDisponibilidad
                      value={nuevoProfBloquesNoDisp}
                      onChange={setNuevoProfBloquesNoDisp}
                    />

                    {/* Beneficio Entrada Tardía EPJA */}
                    <label className="flex items-start gap-2.5 cursor-pointer bg-amber-50/80 border border-amber-200/90 p-2.5 rounded-xl text-xs font-semibold text-slate-800">
                      <input
                        type="checkbox"
                        checked={nuevoProfBeneficioEpja}
                        onChange={(e) => setNuevoProfBeneficioEpja(e.target.checked)}
                        className="mt-0.5 rounded text-amber-600 focus:ring-amber-500"
                      />
                      <div>
                        <span className="block font-bold text-amber-950">Beneficio Entrada Tardía EPJA</span>
                        <span className="text-[11px] text-slate-600 font-normal leading-tight block mt-0.5">
                          Evita programar clases a las 08:00 AM para docentes que también hacen turno vespertino.
                        </span>
                      </div>
                    </label>

                    {/* Desglose No Lectivo Institucional */}
                    <div className="p-3 bg-amber-50/70 rounded-xl border border-amber-200 space-y-2.5">
                      <span className="block text-[11px] font-bold text-amber-950 uppercase">
                        Desglose No Lectivo (Horas)
                      </span>
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div>
                          <label className="block text-[10px] text-amber-900 font-semibold mb-0.5">Ley 20.903</label>
                          <input
                            type="number"
                            min={0}
                            max={15}
                            value={nuevoProfLey}
                            onChange={(e) => setNuevoProfLey(Number(e.target.value))}
                            className="w-full bg-white border border-amber-300 rounded-lg p-1 text-center font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-amber-900 font-semibold mb-0.5" title="Consejo de Profesores / Coordinación">Consejo / Coord.</label>
                          <input
                            type="number"
                            min={0}
                            max={10}
                            value={nuevoProfCoord}
                            onChange={(e) => setNuevoProfCoord(Number(e.target.value))}
                            className="w-full bg-white border border-amber-300 rounded-lg p-1 text-center font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-amber-900 font-semibold mb-0.5">Apoderados</label>
                          <input
                            type="number"
                            min={0}
                            max={6}
                            value={nuevoProfApod}
                            onChange={(e) => setNuevoProfApod(Number(e.target.value))}
                            className="w-full bg-white border border-amber-300 rounded-lg p-1 text-center font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-amber-900 font-semibold mb-0.5">Trab. Pedagógico</label>
                          <input
                            type="number"
                            min={0}
                            max={10}
                            value={nuevoProfTrabPed}
                            onChange={(e) => setNuevoProfTrabPed(Number(e.target.value))}
                            className="w-full bg-white border border-amber-300 rounded-lg p-1 text-center font-bold"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={cargandoDatos}
                className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow transition-all cursor-pointer"
              >
                + Guardar Docente
              </button>
            </form>
          </div>

          {/* Fichas de Desglose Contractual en Tiempo Real */}
          <div data-tour="docentes-lista" className="lg:col-span-2 space-y-4">
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">
                    Desglose Carga Horaria (Bloques 45m + Horas y Minutos) ({profesoresFiltrados.length} de {profesores.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Combina los bloques lectivos (45 min) con horas y minutos exactos (Ley 20.903, Coordinación, Reunión PIE, Trabajo Pedagógico, Colaborativo y Recreo).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-tour="docentes-autorellenar"
                    onClick={handleAutoRellenarTodos}
                    disabled={cargandoDatos}
                    className="px-3 py-1.5 text-xs font-bold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition whitespace-nowrap"
                    title="Rellena automáticamente las horas y minutos restantes de todos los profesores usando Trabajo Pedagógico y Recreo sin modificar las clases"
                  >
                    Auto-rellenar Horas Faltantes (Todos)
                  </button>
                  <input
                    type="text"
                    placeholder="Buscar docente por nombre..."
                    value={busquedaProfs}
                    onChange={(e) => setBusquedaProfs(e.target.value)}
                    className="text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 w-52 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {(busquedaProfs || filtroProfTipo !== 'TODOS' || filtroProfEstado !== 'TODOS') && (
                    <button
                      type="button"
                      onClick={() => {
                        setBusquedaProfs('');
                        setFiltroProfTipo('TODOS');
                        setFiltroProfEstado('TODOS');
                      }}
                      className="px-2.5 py-1.5 text-[11px] font-bold rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200"
                    >
                      ✕ Limpiar
                    </button>
                  )}
                </div>
              </div>

              {/* Barra de Filtros y Orden para Docentes */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
                <select
                  value={filtroProfTipo}
                  onChange={(e) => setFiltroProfTipo(e.target.value as any)}
                  className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-slate-800 font-medium"
                >
                  <option value="TODOS">Todos los tipos</option>
                  <option value="Regular">Solo Docentes Titulares</option>
                  <option value="PIE">Solo Educadoras PIE</option>
                </select>

                <select
                  value={filtroProfEstado}
                  onChange={(e) => setFiltroProfEstado(e.target.value as any)}
                  className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-slate-800 font-medium"
                >
                  <option value="TODOS">Todos los estados</option>
                  <option value="EQUILIBRADO">Equilibrados</option>
                  <option value="POR_ASIGNAR">Con horas por asignar</option>
                  <option value="SOBREASIGNADO">Sobreasignados</option>
                </select>

                <div className="flex items-center gap-1.5 ml-auto">
                  <span className="text-[11px] font-bold text-indigo-700">⇅ Ordenar:</span>
                  <select
                    value={ordenProfs}
                    onChange={(e) => setOrdenProfs(e.target.value as any)}
                    className="bg-indigo-50/70 border border-indigo-300 rounded-xl px-2.5 py-1.5 text-indigo-950 font-bold"
                  >
                    <option value="nombre_asc">Nombre (A → Z)</option>
                    <option value="nombre_desc">Nombre (Z → A)</option>
                    <option value="contrato_desc">Mayor Contrato (h)</option>
                    <option value="asignadas_desc">Más Horas Asignadas</option>
                    <option value="aula_desc">Más Horas de Aula</option>
                    <option value="diferencia_desc">Mayor Sobrecarga / Diferencia</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {profesoresFiltrados.map((p) => {
                const isEditing = editandoProfId === p.id && editProfForm !== null;
                const bloquesAula = p.horas_pedagogicas_asignadas ?? 0;
                const bloquesColab = p.bloques_colaborativos_asignados ?? 0;

                const minAulaAuto = bloquesAula * MINUTOS_POR_BLOQUE;
                const minAulaVista = p.minutos_aula_asignados ?? minAulaAuto;
                const minLeyVista = p.minutos_ley_20903 ?? (p.horas_ley_20903 || 0) * MINUTOS_POR_BLOQUE;
                const minCoordVista = p.minutos_coordinacion ?? (p.horas_coordinacion || 0) * MINUTOS_POR_BLOQUE;
                const minReunionVista = p.minutos_reunion_pie ?? (p.horas_atencion_apoderados || 0) * MINUTOS_POR_BLOQUE;
                const minTrabPedVista = p.minutos_trabajo_pedagogico ?? (p.horas_trabajo_pedagogico || 0) * MINUTOS_POR_BLOQUE;
                const minColabVista = p.minutos_colaborativo_pie ?? bloquesColab * MINUTOS_POR_BLOQUE;
                const minRecreoVista = p.minutos_recreo ?? 170;

                const minAulaEdit = isEditing
                  ? (editProfForm.minutos_lectivos_manual && editProfForm.minutos_lectivos_manual > 0
                      ? editProfForm.minutos_lectivos_manual
                      : minAulaAuto)
                  : minAulaVista;

                const minTotalCalculado = isEditing
                  ? minAulaEdit +
                    Number(editProfForm.minutos_ley_20903 || 0) +
                    Number(editProfForm.minutos_coordinacion || 0) +
                    Number(editProfForm.minutos_reunion_pie || 0) +
                    Number(editProfForm.minutos_trabajo_pedagogico || 0) +
                    Number(editProfForm.minutos_colaborativo_pie || 0) +
                    Number(editProfForm.minutos_recreo || 0)
                  : (p.minutos_totales_asignados ??
                      minAulaVista + minLeyVista + minCoordVista + minReunionVista + minTrabPedVista + minColabVista + minRecreoVista);

                const contratoHoras = isEditing ? Number(editProfForm.horas_contrato || 0) : (p.horas_contrato ?? 0);
                const minContrato = contratoHoras * 60;
                const minDiferencia = minTotalCalculado - minContrato;
                const porcentaje = minContrato > 0 ? Math.min(100, Math.round((minTotalCalculado / minContrato) * 100)) : 0;

                const renderFilaInputHM = (
                  etiqueta: string,
                  minutosVal: number,
                  onChangeMinutos: (nuevoMin: number) => void,
                  subtexto?: string
                ) => {
                  const h = Math.floor(Math.max(0, minutosVal) / 60);
                  const m = Math.max(0, minutosVal) % 60;
                  return (
                    <tr className="border-b border-slate-200">
                      <td className="py-1.5 px-2.5 font-semibold text-slate-800 text-[11px]">
                        {etiqueta}
                        {subtexto && <span className="block text-[9px] font-normal text-slate-500">{subtexto}</span>}
                      </td>
                      <td className="py-1.5 px-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            max={44}
                            value={h}
                            onChange={(e) => onChangeMinutos(Math.max(0, Number(e.target.value)) * 60 + m)}
                            className="w-12 bg-white border border-emerald-300 rounded px-1 py-0.5 text-center font-bold text-slate-900 text-xs"
                          />
                          <span className="text-[10px] font-bold text-slate-600">h</span>
                          <input
                            type="number"
                            min={0}
                            max={59}
                            step={5}
                            value={m}
                            onChange={(e) => onChangeMinutos(h * 60 + Math.max(0, Math.min(59, Number(e.target.value))))}
                            className="w-12 bg-white border border-emerald-300 rounded px-1 py-0.5 text-center font-bold text-slate-900 text-xs"
                          />
                          <span className="text-[10px] font-bold text-slate-600">m</span>
                        </div>
                      </td>
                    </tr>
                  );
                };

                return (
                  <div
                    key={p.id}
                    className={`bg-white rounded-2xl shadow-sm border p-5 space-y-3.5 transition-all ${
                      isEditing
                        ? 'border-emerald-500 ring-2 ring-emerald-100 shadow-md'
                        : 'border-slate-200 hover:shadow-md'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        {isEditing ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={editProfForm.nombre}
                              onChange={(e) => setEditProfForm({ ...editProfForm, nombre: e.target.value })}
                              className="w-full text-xs font-bold bg-slate-50 border border-indigo-300 rounded-lg px-2.5 py-1.5 text-slate-900"
                              placeholder="Nombre del docente"
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                              <select
                                value={editProfForm.tipo}
                                onChange={(e) =>
                                  setEditProfForm({ ...editProfForm, tipo: e.target.value as TipoProfesor })
                                }
                                className="text-[11px] font-bold bg-slate-50 border border-slate-300 rounded-lg px-2 py-1"
                              >
                                <option value="Regular">Docente Titular</option>
                                <option value="PIE">Docente PIE</option>
                              </select>
                              <select
                                value={editProfForm.jornada_laboral}
                                onChange={(e) =>
                                  setEditProfForm({ ...editProfForm, jornada_laboral: e.target.value as any })
                                }
                                className="text-[11px] font-semibold bg-slate-50 border border-slate-300 rounded-lg px-2 py-1"
                              >
                                <option value="COMPLETA">Completa</option>
                                <option value="MAÑANA">Mañana</option>
                                <option value="TARDE">Tarde</option>
                                <option value="VESPERTINA">Vespertina</option>
                              </select>
                              <label className="flex items-center gap-1.5 text-[10px] font-semibold text-indigo-950 bg-indigo-50 border border-indigo-200 px-2 py-1 rounded-lg cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editProfForm.asiste_consejo_profesores ?? true}
                                  onChange={(e) =>
                                    setEditProfForm({ ...editProfForm, asiste_consejo_profesores: e.target.checked })
                                  }
                                  className="rounded text-indigo-600 focus:ring-indigo-500"
                                />
                                <span>Asiste a Consejo de Profesores</span>
                              </label>
                              <label className="flex items-center gap-1.5 text-[10px] font-semibold text-amber-950 bg-amber-50 border border-amber-200 px-2 py-1 rounded-lg cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={editProfForm.beneficio_epja_ingreso_tardio}
                                  onChange={(e) =>
                                    setEditProfForm({ ...editProfForm, beneficio_epja_ingreso_tardio: e.target.checked })
                                  }
                                  className="rounded text-amber-600 focus:ring-amber-500"
                                />
                                <span>Beneficio Entrada Tardía EPJA</span>
                              </label>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5">
                              
                              <h4 className="font-bold text-slate-900 text-sm truncate">{p.nombre}</h4>
                            </div>
                            <div className="flex flex-wrap gap-1 mt-1">
                              <span
                                className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                  p.tipo === 'PIE'
                                    ? 'bg-purple-100 text-purple-800 border-purple-200'
                                    : 'bg-blue-100 text-blue-800 border-blue-200'
                                }`}
                              >
                                {p.tipo === 'PIE' ? 'Educador/a PIE' : 'Docente Titular'}
                              </span>
                              <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                                {p.jornada_laboral === 'MAÑANA'
                                  ? 'Mañana'
                                  : p.jornada_laboral === 'TARDE'
                                    ? 'Tarde'
                                    : p.jornada_laboral === 'VESPERTINA'
                                      ? 'Vespertina'
                                      : 'Completa'}
                              </span>
                              {p.beneficio_epja_ingreso_tardio === true && (
                                <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200">
                                  Entrada Tardía
                                </span>
                              )}
                              {p.asiste_consejo_profesores === false && (
                                <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-300" title="Docente exento de asistir a Consejo de Profesores (Martes 16:30 - 18:30)">
                                  Exento Consejo
                                </span>
                              )}
                            </div>
                            {p.bloques_no_disponibles && (
                              <div
                                className="text-[9px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded px-1.5 py-0.5 mt-1 truncate max-w-[240px]"
                                title={`Restricciones: ${p.bloques_no_disponibles}`}
                              >
                                No disp: {p.bloques_no_disponibles}
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {!isEditing && minDiferencia !== 0 && (
                          <button
                            onClick={() => handleAutoRellenarProfesor(p.id, p.nombre)}
                            className="text-[11px] font-bold px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 transition"
                            title="Rellenar automáticamente las horas y minutos restantes con Trabajo Pedagógico"
                          >
                            Rellenar
                          </button>
                        )}
                        {!isEditing && (
                          <button
                            onClick={() => handleIniciarEdicionProfesor(p)}
                            className="text-xs font-bold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 transition"
                            title="Editar desglose en horas y minutos"
                          >
                            Editar
                          </button>
                        )}
                        {!isEditing && (
                          <button
                            type="button"
                            onClick={() => handleAbrirReemplazo(p.id)}
                            className="text-[11px] font-bold px-2 py-1 rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 transition cursor-pointer"
                            title="Clonar horario para docente de reemplazo por licencia médica"
                          >
                            Reemplazo
                          </button>
                        )}
                        <button
                          onClick={() => handleEliminarProfesor(p.id)}
                          className="text-rose-400 hover:text-rose-600 text-xs p-1"
                          title="Eliminar docente"
                        >
                          Eliminar
                        </button>
                      </div>
                    </div>

                    {/* Medidor Contractual en Horas y Minutos */}
                    <div className="space-y-1.5 bg-slate-50 p-3 rounded-xl border border-slate-100">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-semibold text-slate-600 flex flex-wrap items-center gap-1">
                          Total:{' '}
                          <span className="font-bold text-slate-900">{formatearMinutos(minTotalCalculado)}</span> /
                          {isEditing ? (
                            <span className="inline-flex items-center gap-1">
                              <input
                                type="number"
                                min={1}
                                max={44}
                                value={editProfForm.horas_contrato}
                                onChange={(e) =>
                                  setEditProfForm({
                                    ...editProfForm,
                                    horas_contrato: Number(e.target.value),
                                  })
                                }
                                className="w-14 bg-white border border-indigo-300 rounded px-1.5 py-0.5 text-center font-bold text-indigo-700"
                              />
                              <span>horas contrato</span>
                            </span>
                          ) : (
                            <span className="font-bold text-slate-800">{contratoHoras} horas</span>
                          )}
                        </span>
                        <span
                          className={`font-bold text-[11px] px-2 py-0.5 rounded-full ${
                            minDiferencia === 0
                              ? 'bg-emerald-100 text-emerald-800'
                              : minDiferencia < 0
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {minDiferencia === 0
                            ? 'Equilibrado (0m)'
                            : minDiferencia < 0
                              ? `Faltan ${formatearMinutos(Math.abs(minDiferencia))}`
                              : `Sobran +${formatearMinutos(minDiferencia)}`}
                        </span>
                      </div>

                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-500 rounded-full ${
                            minDiferencia === 0
                              ? 'bg-emerald-500'
                              : minDiferencia < 0
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                          }`}
                          style={{ width: `${porcentaje}%` }}
                        />
                      </div>
                    </div>

                    {/* TABLA ESTILO OFICIAL: DESGLOSE CARGA HORARIA (MODO EDICIÓN vs MODO VISTA) */}
                    {isEditing ? (
                      <div className="space-y-2.5">
                        <div className="rounded-xl overflow-hidden border border-emerald-300 shadow-2xs">
                          <div className="bg-emerald-200/80 px-3 py-1.5 flex items-center justify-between border-b border-emerald-300">
                            <span className="text-[11px] font-extrabold text-emerald-950 uppercase tracking-wide">
                              DESGLOSE CARGA HORARIA (Horas y Minutos)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const otros =
                                  minAulaEdit +
                                  Number(editProfForm.minutos_ley_20903 || 0) +
                                  Number(editProfForm.minutos_coordinacion || 0) +
                                  Number(editProfForm.minutos_reunion_pie || 0) +
                                  Number(editProfForm.minutos_colaborativo_pie || 0) +
                                  Number(editProfForm.minutos_recreo || 0);
                                const saldo = Math.max(0, editProfForm.horas_contrato * 60 - otros);
                                setEditProfForm({
                                  ...editProfForm,
                                  minutos_trabajo_pedagogico: saldo,
                                });
                              }}
                              className="text-[10px] font-bold bg-emerald-700 hover:bg-emerald-800 text-white px-2 py-0.5 rounded-lg transition"
                              title="Calcula automáticamente las horas y minutos restantes para completar el contrato y los asigna a Trabajo Pedagógico"
                            >
                              Rellenar saldo en Trab. Pedagógico
                            </button>
                          </div>

                          <table className="w-full text-left border-collapse bg-white">
                            <tbody>
                              {renderFilaInputHM(
                                'HORAS LECTIVAS',
                                minAulaEdit,
                                (val) => setEditProfForm({ ...editProfForm, minutos_lectivos_manual: val }),
                                `Horario actual: ${bloquesAula} bloques × 45m = ${formatearMinutos(minAulaAuto)}`
                              )}
                              {renderFilaInputHM(
                                'LEY 20.903',
                                editProfForm.minutos_ley_20903,
                                (val) => setEditProfForm({ ...editProfForm, minutos_ley_20903: val })
                              )}
                              {renderFilaInputHM(
                                'CONSEJO DE PROFESORES / COORDINACIÓN',
                                editProfForm.minutos_coordinacion,
                                (val) => setEditProfForm({ ...editProfForm, minutos_coordinacion: val })
                              )}
                              {renderFilaInputHM(
                                editProfForm.tipo === 'PIE' ? 'REUNIÓN PIE' : 'ATENCIÓN APODERADOS',
                                editProfForm.minutos_reunion_pie,
                                (val) => setEditProfForm({ ...editProfForm, minutos_reunion_pie: val })
                              )}
                              {renderFilaInputHM(
                                'TRABAJO PEDAGÓGICO',
                                editProfForm.minutos_trabajo_pedagogico,
                                (val) => setEditProfForm({ ...editProfForm, minutos_trabajo_pedagogico: val }),
                                'Rellena las horas/minutos restantes del contrato'
                              )}
                              {renderFilaInputHM(
                                editProfForm.tipo === 'PIE' ? 'COLABORATIVO PIE' : 'TRABAJO COLABORATIVO',
                                editProfForm.minutos_colaborativo_pie,
                                (val) => setEditProfForm({ ...editProfForm, minutos_colaborativo_pie: val }),
                                bloquesColab > 0 ? `${bloquesColab} blq en grupo (${formatearMinutos(bloquesColab * 45)})` : undefined
                              )}
                              {renderFilaInputHM(
                                'RECREO',
                                editProfForm.minutos_recreo,
                                (val) => setEditProfForm({ ...editProfForm, minutos_recreo: val })
                              )}
                              <tr className="bg-slate-100 font-extrabold text-xs text-slate-900">
                                <td className="py-1.5 px-2.5">TOTAL</td>
                                <td className="py-1.5 px-2.5 text-right">{formatearMinutos(minTotalCalculado)}</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>

                        {editProfForm.minutos_lectivos_manual !== null && (
                          <button
                            type="button"
                            onClick={() => setEditProfForm({ ...editProfForm, minutos_lectivos_manual: null })}
                            className="text-[10px] font-semibold text-indigo-600 hover:underline"
                          >
                            ↺ Volver a calcular Horas Lectivas automáticamente desde los bloques ({bloquesAula} blq = {formatearMinutos(minAulaAuto)})
                          </button>
                        )}

                        <div className="pt-1">
                          <SelectorDisponibilidad
                            compacto
                            value={editProfForm.bloques_no_disponibles}
                            onChange={(nuevoVal) =>
                              setEditProfForm({
                                ...editProfForm,
                                bloques_no_disponibles: nuevoVal,
                              })
                            }
                          />
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditandoProfId(null);
                              setEditProfForm(null);
                            }}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 bg-white border border-slate-300 hover:bg-slate-100"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={guardandoProfEdit}
                            onClick={() => handleGuardarEdicionProfesor(p.id)}
                            className="px-3.5 py-1.5 rounded-lg text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-xs"
                          >
                            {guardandoProfEdit ? 'Guardando...' : 'Guardar Desglose'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-xl overflow-hidden border border-slate-300">
                        <div className="bg-emerald-200/75 px-3 py-1.5 border-b border-slate-300 flex items-center justify-between">
                          <span className="text-[11px] font-extrabold text-slate-900 uppercase tracking-wide">
                            DESGLOSE CARGA HORARIA
                          </span>
                          <span className="text-[10px] font-bold text-emerald-950">
                            Aula en horario: {bloquesAula} blq ({formatearMinutos(minAulaAuto)})
                          </span>
                        </div>
                        <table className="w-full text-left border-collapse text-[11px]">
                          <tbody className="divide-y divide-slate-200">
                            <tr>
                              <td className="py-1.5 px-2.5 font-medium text-slate-800">HORAS LECTIVAS</td>
                              <td className="py-1.5 px-2.5 text-right font-semibold text-slate-900">
                                {formatearMinutos(minAulaVista)}{' '}
                                <span className="text-[10px] text-indigo-600 font-normal">({bloquesAula} blq)</span>
                              </td>
                            </tr>
                            <tr>
                              <td className="py-1.5 px-2.5 font-medium text-slate-800">LEY 20.903</td>
                              <td className="py-1.5 px-2.5 text-right font-semibold text-slate-900">
                                {formatearMinutos(minLeyVista)}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-1.5 px-2.5 font-medium text-slate-800">CONSEJO DE PROFESORES / COORDINACIÓN</td>
                              <td className="py-1.5 px-2.5 text-right font-semibold text-slate-900">
                                {formatearMinutos(minCoordVista)}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-1.5 px-2.5 font-medium text-slate-800">
                                {p.tipo === 'PIE' ? 'REUNIÓN PIE' : 'ATENCIÓN APODERADOS'}
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-semibold text-slate-900">
                                {formatearMinutos(minReunionVista)}
                              </td>
                            </tr>
                            <tr className="bg-amber-50/40">
                              <td className="py-1.5 px-2.5 font-medium text-slate-800">TRABAJO PEDAGÓGICO</td>
                              <td className="py-1.5 px-2.5 text-right font-semibold text-amber-900">
                                {formatearMinutos(minTrabPedVista)}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-1.5 px-2.5 font-medium text-slate-800">
                                {p.tipo === 'PIE' ? 'COLABORATIVO PIE' : 'TRABAJO COLABORATIVO'}
                              </td>
                              <td className="py-1.5 px-2.5 text-right font-semibold text-slate-900">
                                {formatearMinutos(minColabVista)}
                              </td>
                            </tr>
                            <tr>
                              <td className="py-1.5 px-2.5 font-medium text-slate-800">RECREO</td>
                              <td className="py-1.5 px-2.5 text-right font-semibold text-slate-900">
                                {formatearMinutos(minRecreoVista)}
                              </td>
                            </tr>
                            <tr className="bg-slate-100 font-extrabold text-xs text-slate-900 border-t-2 border-slate-300">
                              <td className="py-1.5 px-2.5">TOTAL</td>
                              <td className="py-1.5 px-2.5 text-right">{formatearMinutos(minTotalCalculado)}</td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    )}
                            </div>
                          );
              })}
                        </div>
                      </div>
                    </div>
      )}

                    {/* ============================================================== */}
                    {/* 5. PESTAÑA: CURSOS */}
                    {/* ============================================================== */}
                    {tabActiva === 'cursos' && (
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div data-tour="cursos-form" className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 h-fit">
                          <h3 className="text-base font-bold text-slate-900 mb-1">Nuevo Curso</h3>
                          <p className="text-xs text-slate-500 mb-4">
                            Registra niveles para Parvularia (Kínder/Pre-Kínder), Básica, Media y Jornada Vespertina (EPJA).
                          </p>
                          <form onSubmit={handleCrearCurso} className="space-y-4">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">Nombre del Curso *</label>
                              <input
                                type="text"
                                placeholder="Ej: Kínder A, Pre-Kínder A, 2° Básico A, 3° Medio B..."
                                value={nuevoCursoNombre}
                                onChange={(e) => setNuevoCursoNombre(e.target.value)}
                                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800"
                                required
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">Nivel Educativo *</label>
                              <select
                                value={nuevoCursoNivel}
                                onChange={(e) => {
                                  const niv = e.target.value as NivelCurso;
                                  setNuevoCursoNivel(niv);
                                  if (niv === 'Parvularia') setNuevoCursoJornada('MAÑANA');
                                  else if (niv === 'EPJA') setNuevoCursoJornada('VESPERTINA');
                                  else setNuevoCursoJornada('COMPLETA');
                                }}
                                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 font-semibold"
                              >
                                <option value="Parvularia">Educación Parvularia (Kínder / Pre-Kínder)</option>
                                <option value="Basica">Educación Básica (Diurno)</option>
                                <option value="Media">Educación Media (Diurno)</option>
                                <option value="EPJA">EPJA Adultos (Vespertino 18:00 - 20:15)</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">Jornada del Curso *</label>
                              <select
                                value={nuevoCursoJornada}
                                onChange={(e) => setNuevoCursoJornada(e.target.value as any)}
                                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800 font-semibold"
                              >
                                <option value="MAÑANA">Jornada Mañana (Kínder: Bloques 1 a 6 | 08:00 - 13:10)</option>
                                <option value="TARDE">Jornada Tarde (Pre-Kínder: Bloques 7 a 10 | 13:50 - 18:00)</option>
                                <option value="COMPLETA">Jornada Completa (Básica/Media: Bloques 1 a 9)</option>
                                <option value="VESPERTINA">Jornada Vespertina (EPJA: Bloques 11 y 12 | 18:00 - 20:15)</option>
                              </select>
                            </div>

                            <button
                              type="submit"
                              className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs"
                            >
                              + Guardar Curso
                            </button>
                          </form>
                        </div>

                        <div data-tour="cursos-lista" className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                            <h3 className="font-bold text-slate-900 text-sm">
                              Cursos Registrados ({cursosFiltrados.length} de {cursos.length})
                            </h3>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <input
                                type="text"
                                placeholder="Buscar curso..."
                                value={busquedaCursos}
                                onChange={(e) => setBusquedaCursos(e.target.value)}
                                className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1 w-36"
                              />
                              <select
                                value={filtroNivelCurso}
                                onChange={(e) => setFiltroNivelCurso(e.target.value)}
                                className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1 text-slate-800"
                              >
                                <option value="TODOS">Todos los niveles</option>
                                <option value="Parvularia">Parvularia</option>
                                <option value="Basica">Básica</option>
                                <option value="Media">Media</option>
                                <option value="EPJA">EPJA</option>
                              </select>
                              <select
                                value={ordenCursos}
                                onChange={(e) => setOrdenCursos(e.target.value as any)}
                                className="bg-indigo-50/70 border border-indigo-300 rounded-xl px-2.5 py-1 text-indigo-950 font-bold"
                              >
                                <option value="escolar_asc">Orden Escolar (Pre-Kínder → EPJA)</option>
                                <option value="nombre_asc">Alfabético (A → Z)</option>
                              </select>
                            </div>
                          </div>
                          <table className="w-full text-left text-xs">
                            <tbody className="divide-y divide-slate-200">
                              {cursosFiltrados.map((c) => {
                                const editando = editandoCursoId === c.id && editCursoForm;
                                if (editando) {
                                  return (
                                    <tr key={c.id} className="bg-indigo-50/70">
                                      <td className="py-2.5 px-3">
                                        <input
                                          type="text"
                                          value={editCursoForm.nombre}
                                          onChange={(e) => setEditCursoForm({ ...editCursoForm, nombre: e.target.value })}
                                          className="w-full text-xs bg-white border border-indigo-300 rounded-lg px-2.5 py-1.5 font-bold text-slate-900"
                                        />
                                      </td>
                                      <td className="py-2.5 px-3">
                                        <div className="flex flex-wrap items-center justify-center gap-1.5">
                                          <select
                                            value={editCursoForm.nivel}
                                            onChange={(e) =>
                                              setEditCursoForm({ ...editCursoForm, nivel: e.target.value as NivelCurso })
                                            }
                                            className="text-xs bg-white border border-slate-300 rounded-lg px-2 py-1 font-semibold"
                                          >
                                            <option value="Parvularia">Parvularia</option>
                                            <option value="Basica">Básica</option>
                                            <option value="Media">Media</option>
                                            <option value="EPJA">EPJA</option>
                                          </select>
                                          <select
                                            value={editCursoForm.jornada}
                                            onChange={(e) =>
                                              setEditCursoForm({ ...editCursoForm, jornada: e.target.value as any })
                                            }
                                            className="text-xs bg-white border border-slate-300 rounded-lg px-2 py-1 font-semibold"
                                          >
                                            <option value="MAÑANA">Mañana</option>
                                            <option value="TARDE">Tarde</option>
                                            <option value="COMPLETA">Completa</option>
                                            <option value="VESPERTINA">Vespertina</option>
                                          </select>
                                        </div>
                                      </td>
                                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                        <div className="inline-flex items-center gap-1">
                                          <button
                                            type="button"
                                            disabled={guardandoCursoEdit}
                                            onClick={() => handleGuardarEdicionCurso(c.id)}
                                            className="p-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer disabled:opacity-50"
                                            title="Guardar curso"
                                          >
                                            <Check className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditandoCursoId(null);
                                              setEditCursoForm(null);
                                            }}
                                            className="p-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 cursor-pointer"
                                            title="Cancelar"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                }
                                return (
                                  <tr key={c.id} className="hover:bg-slate-50/50">
                                    <td className="py-3 px-4 font-bold text-slate-800">{c.nombre}</td>
                                    <td className="py-3 px-4 text-center space-x-1.5">
                                      <span
                                        className={`px-2.5 py-0.5 rounded-full font-bold text-[10px] border ${c.nivel === 'Parvularia'
                                            ? 'bg-pink-100 text-pink-900 border-pink-300'
                                            : c.nivel === 'EPJA'
                                              ? 'bg-amber-100 text-amber-900 border-amber-300'
                                              : c.nivel === 'Media'
                                                ? 'bg-blue-100 text-blue-900 border-blue-300'
                                                : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                          }`}
                                      >
                                        {c.nivel === 'Parvularia'
                                          ? 'Parvularia'
                                          : c.nivel === 'EPJA'
                                            ? 'EPJA (Vespertino)'
                                            : c.nivel}
                                      </span>
                                      <span className="px-2 py-0.5 rounded-full font-semibold text-[10px] bg-slate-100 text-slate-700 border border-slate-200">
                                        {c.jornada === 'MAÑANA'
                                          ? 'Mañana'
                                          : c.jornada === 'TARDE'
                                            ? 'Tarde'
                                            : c.jornada === 'VESPERTINA'
                                              ? 'Vespertina'
                                              : 'Completa'}
                                      </span>
                                    </td>
                                    <td className="py-3 px-4 text-right whitespace-nowrap">
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => handleIniciarEdicionCurso(c)}
                                          className="p-1.5 rounded-lg text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 transition-colors cursor-pointer"
                                          title="Editar curso"
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleEliminarCurso(c.id)}
                                          className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                                          title="Eliminar curso"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* ============================================================== */}
                    {/* 6. PESTAÑA: MATERIAS */}
                    {/* ============================================================== */}
                    {tabActiva === 'materias' && (
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div data-tour="materias-form" className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 h-fit">
                          <h3 className="text-base font-bold text-slate-900 mb-1">Nueva Asignatura</h3>
                          <p className="text-xs text-slate-500 mb-4">Añade materias al catálogo institucional.</p>
                          <form onSubmit={handleCrearMateria} className="space-y-4">
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">Nombre *</label>
                              <input
                                type="text"
                                placeholder="Ej: Química, Filosofía, Arte..."
                                value={nuevaMateriaNombre}
                                onChange={(e) => setNuevaMateriaNombre(e.target.value)}
                                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800"
                                required
                              />
                            </div>
                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1">Área</label>
                              <select
                                value={nuevaMateriaArea}
                                onChange={(e) => setNuevaMateriaArea(e.target.value)}
                                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-800"
                              >
                                <option value="General">General</option>
                                <option value="Científica">Científica</option>
                                <option value="Humanista">Humanista</option>
                                <option value="Idiomas">Idiomas</option>
                                <option value="Artística">Artística</option>
                                <option value="Deportiva">Deportiva</option>
                                <option value="Tecnológica">Tecnológica</option>
                                <option value="Formación">Formación</option>
                              </select>
                            </div>
                            <button
                              type="submit"
                              className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs cursor-pointer"
                            >
                              + Guardar Materia
                            </button>
                          </form>
                        </div>

                        <div data-tour="materias-lista" className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                            <h3 className="font-bold text-slate-900 text-sm">
                              Catálogo Institucional ({materiasFiltradas.length} de {materias.length})
                            </h3>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <input
                                type="text"
                                placeholder="Buscar asignatura..."
                                value={busquedaMaterias}
                                onChange={(e) => setBusquedaMaterias(e.target.value)}
                                className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1 w-40"
                              />
                              <select
                                value={filtroAreaMateria}
                                onChange={(e) => setFiltroAreaMateria(e.target.value)}
                                className="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1 text-slate-800"
                              >
                                <option value="TODAS">Todas las áreas</option>
                                <option value="General">General</option>
                                <option value="Científica">Científica</option>
                                <option value="Humanista">Humanista</option>
                                <option value="Idiomas">Idiomas</option>
                                <option value="Artística">Artística</option>
                                <option value="Deportiva">Deportiva</option>
                                <option value="Tecnológica">Tecnológica</option>
                                <option value="Formación">Formación</option>
                              </select>
                              <select
                                value={ordenMaterias}
                                onChange={(e) => setOrdenMaterias(e.target.value as any)}
                                className="bg-indigo-50/70 border border-indigo-300 rounded-xl px-2.5 py-1 text-indigo-950 font-bold"
                              >
                                <option value="nombre_asc">⇅ Nombre (A → Z)</option>
                                <option value="nombre_desc">⇅ Nombre (Z → A)</option>
                                <option value="area_asc">⇅ Agrupar por Área</option>
                              </select>
                            </div>
                          </div>
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] text-slate-500 uppercase">
                              <tr>
                                <th className="py-2.5 px-4 font-bold">Asignatura</th>
                                <th className="py-2.5 px-4 font-bold text-center">Área</th>
                                <th className="py-2.5 px-4 font-bold text-right">Acciones</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {materiasFiltradas.map((m) => {
                                const estaEditando = editandoMateriaId === m.id;
                                return (
                                  <tr key={m.id} className={estaEditando ? 'bg-indigo-50/60' : 'hover:bg-slate-50/50'}>
                                    <td className="py-2.5 px-4 font-bold text-slate-800">
                                      {estaEditando ? (
                                        <input
                                          type="text"
                                          value={editMateriaNombre}
                                          onChange={(e) => setEditMateriaNombre(e.target.value)}
                                          className="w-full text-xs bg-white border border-indigo-300 rounded-lg px-2.5 py-1.5 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                          autoFocus
                                        />
                                      ) : (
                                        m.nombre
                                      )}
                                    </td>
                                    <td className="py-2.5 px-4 text-center">
                                      {estaEditando ? (
                                        <select
                                          value={editMateriaArea}
                                          onChange={(e) => setEditMateriaArea(e.target.value)}
                                          className="text-xs bg-white border border-indigo-300 rounded-lg px-2 py-1.5 text-slate-800 font-semibold"
                                        >
                                          <option value="General">General</option>
                                          <option value="Científica">Científica</option>
                                          <option value="Humanista">Humanista</option>
                                          <option value="Idiomas">Idiomas</option>
                                          <option value="Artística">Artística</option>
                                          <option value="Deportiva">Deportiva</option>
                                          <option value="Tecnológica">Tecnológica</option>
                                          <option value="Formación">Formación</option>
                                        </select>
                                      ) : (
                                        <span className="px-2 py-0.5 rounded-full font-semibold text-[10px] bg-slate-100 text-slate-700">
                                          {m.area || 'General'}
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                                      {estaEditando ? (
                                        <div className="inline-flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => handleGuardarEdicionMateria(m.id)}
                                            className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-[11px] cursor-pointer"
                                          >
                                            Guardar
                                          </button>
                                          <button
                                            type="button"
                                            onClick={handleCancelarEdicionMateria}
                                            className="px-2.5 py-1 bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold rounded-lg text-[11px] cursor-pointer"
                                          >
                                            Cancelar
                                          </button>
                                        </div>
                                      ) : (
                                        <div className="inline-flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            onClick={() => handleIniciarEdicionMateria(m)}
                                            className="px-2.5 py-1 text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 rounded-lg font-bold text-[11px] cursor-pointer"
                                          >
                                            Editar
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => handleEliminarMateria(m)}
                                            className="px-2.5 py-1 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg font-semibold text-[11px] cursor-pointer"
                                          >
                                            Eliminar
                                          </button>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* ============================================================== */}
                    {/* PASO 6: REVISAR SEMÁFORO Y GENERAR HORARIO                     */}
                    {/* ============================================================== */}
                    {tabActiva === 'generar' && (
                      <div className="space-y-6">
                        {/* Semáforo Pre-Generación */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                          <div
                            onClick={() => irAPaso('cursos')}
                            className={`p-5 rounded-2xl border bg-white cursor-pointer hover:shadow-md transition-all ${
                              cursos.length > 0 ? 'border-emerald-200' : 'border-rose-300 bg-rose-50/40'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-slate-500 uppercase">Paso 1 · Cursos</span>
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${cursos.length > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                {cursos.length > 0 ? '✓ Listo' : 'Faltan'}
                              </span>
                            </div>
                            <div className="text-3xl font-extrabold text-slate-900 mt-2">{cursos.length}</div>
                            <p className="text-xs text-slate-500 mt-1">Cursos configurados en el colegio</p>
                          </div>

                          <div
                            onClick={() => irAPaso('materias')}
                            className={`p-5 rounded-2xl border bg-white cursor-pointer hover:shadow-md transition-all ${
                              materias.length > 0 ? 'border-emerald-200' : 'border-amber-300'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-slate-500 uppercase">Paso 2 · Asignaturas</span>
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${materias.length > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                {materias.length > 0 ? '✓ Listo' : 'Revisar'}
                              </span>
                            </div>
                            <div className="text-3xl font-extrabold text-slate-900 mt-2">{materias.length}</div>
                            <p className="text-xs text-slate-500 mt-1">Asignaturas en catálogo oficial</p>
                          </div>

                          <div
                            onClick={() => irAPaso('profesores')}
                            className={`p-5 rounded-2xl border bg-white cursor-pointer hover:shadow-md transition-all ${
                              profesores.length === 0
                                ? 'border-rose-300 bg-rose-50/40'
                                : profsSobreasignados.length > 0
                                ? 'border-amber-300 bg-amber-50/30'
                                : 'border-emerald-200'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-slate-500 uppercase">Paso 3 · Docentes</span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  profesores.length === 0
                                    ? 'bg-rose-100 text-rose-800'
                                    : profsSobreasignados.length > 0
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {profesores.length === 0
                                  ? 'Faltan'
                                  : profsSobreasignados.length > 0
                                  ? `⚠ ${profsSobreasignados.length} sobreasign.`
                                  : '✓ Equilibrados'}
                              </span>
                            </div>
                            <div className="text-3xl font-extrabold text-slate-900 mt-2">{profesores.length}</div>
                            <p className="text-xs text-slate-500 mt-1">
                              {profsEquilibrados.length} equilibrados · {profesores.filter((p) => p.tipo === 'PIE').length} PIE
                            </p>
                          </div>

                          <div
                            onClick={() => irAPaso('cargas')}
                            className={`p-5 rounded-2xl border bg-white cursor-pointer hover:shadow-md transition-all ${
                              cargas.length > 0 ? 'border-emerald-200' : 'border-rose-300 bg-rose-50/40'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-slate-500 uppercase">Paso 4 · Cargas</span>
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${cargas.length > 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                                {cargas.length > 0 ? '✓ Listo' : 'Faltan'}
                              </span>
                            </div>
                            <div className="text-3xl font-extrabold text-slate-900 mt-2">{cargas.length}</div>
                            <p className="text-xs text-slate-500 mt-1">
                              {cargasConPie.length} con PIE · {bandas.length} bandas electivas
                            </p>
                          </div>
                        </div>

                        {/* Alerta puntual si existen docentes sobreasignados */}
                        {profsSobreasignados.length > 0 && (
                          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="space-y-1">
                              <div className="text-sm font-bold text-amber-950">
                                ⚠️ Atención: {profsSobreasignados.length} docente(s) superan sus horas de contrato
                              </div>
                              <p className="text-xs text-amber-900">
                                {profsSobreasignados.slice(0, 5).map((p) => p.nombre).join(' • ')}
                                {profsSobreasignados.length > 5 ? ` y ${profsSobreasignados.length - 5} más` : ''}
                              </p>
                            </div>
                            <button
                              onClick={() => {
                                setFiltroProfEstado('SOBREASIGNADO');
                                irAPaso('profesores');
                              }}
                              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer"
                            >
                              Revisar Docentes en Paso 3 →
                            </button>
                          </div>
                        )}

                        {/* Panel Central de Ejecución */}
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 md:p-8 space-y-6">
                          <div className="max-w-2xl">
                            <h2 className="text-xl font-extrabold text-slate-900">
                              Listo para calcular el Horario Escolar
                            </h2>
                            <p className="text-sm text-slate-600 mt-1">
                              El motor Google OR-Tools respeta 0 topes de aula, Co-Docencia PIE sincronizada, Consejo de Profesores, jornada EPJA y Lenguaje/Matemática en primeras horas para 1° a 6° Básico.
                            </p>
                          </div>

                          {/* Selector simple de modo de optimización */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <button
                              type="button"
                              onClick={() => setModoGeneracion('profundo')}
                              className={`text-left p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                                modoGeneracion === 'profundo'
                                  ? 'border-indigo-600 bg-indigo-50/60'
                                  : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-sm text-slate-900">🚀 Optimización Profunda (60 seg)</span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                                  Recomendada
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 mt-1.5">
                                Evalúa miles de combinaciones en paralelo para lograr la mayor compactación docente y mínimas ventanas.
                              </p>
                            </button>

                            <button
                              type="button"
                              onClick={() => setModoGeneracion('rapido')}
                              className={`text-left p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                                modoGeneracion === 'rapido'
                                  ? 'border-indigo-600 bg-indigo-50/60'
                                  : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-sm text-slate-900">⏱️ Generación Estándar (~35 seg)</span>
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
                                  Pruebas rápidas
                                </span>
                              </div>
                              <p className="text-xs text-slate-600 mt-1.5">
                                Más rápida para probar cambios puntuales en cursos, docentes o cargas académicas.
                              </p>
                            </button>
                          </div>

                          {/* Botón principal único + alternativa automática */}
                          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 pt-2 border-t border-slate-100">
                            <button
                              onClick={() => {
                                if (modoGeneracion === 'profundo' && onGenerarHorarioProfundo) {
                                  onGenerarHorarioProfundo();
                                } else {
                                  onGenerarHorarioYVer();
                                }
                              }}
                              disabled={!listoParaGenerar || isLoading || cargandoDatos || autoconfigurando}
                              className="flex items-center justify-center gap-2 px-6 py-3.5 text-sm font-extrabold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-md transition-all disabled:opacity-50 cursor-pointer"
                            >
                              <span>🚀</span>
                              <span>
                                {isLoading
                                  ? 'Generando horario...'
                                  : modoGeneracion === 'profundo'
                                  ? 'Generar Horario Óptimo (60s)'
                                  : 'Generar Horario Estándar'}
                              </span>
                            </button>

                            <button
                              onClick={handleAutoConfigurarLocal}
                              disabled={!listoParaGenerar || isLoading || cargandoDatos || autoconfigurando}
                              className="flex items-center justify-center gap-2 px-5 py-3.5 text-sm font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-xl transition-all disabled:opacity-50 cursor-pointer"
                              title="Completa horas JEC faltantes, equilibra horas no lectivas, ajusta topes y genera el horario automáticamente"
                            >
                              <span>⚡</span>
                              <span>{autoconfigurando ? 'Autoconfigurando...' : 'Auto-Ajustar Topes / JEC y Generar'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Barra Inferior de Navegación del Asistente (Anterior / Siguiente) */}
                    <div className="flex items-center justify-between pt-4 border-t border-slate-200">
                      {pasoIdx > 0 ? (
                        <button
                          onClick={() => irAPaso(pasosFlujo[pasoIdx - 1].id)}
                          className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs sm:text-sm font-bold shadow-2xs transition-all cursor-pointer"
                        >
                          ← Paso {pasosFlujo[pasoIdx - 1].num}: {pasosFlujo[pasoIdx - 1].corto}
                        </button>
                      ) : (
                        <div />
                      )}

                      <span className="text-xs font-semibold text-slate-400 hidden sm:inline">
                        Paso {pasoActual.num} de {pasosFlujo.length}
                      </span>

                      {pasoIdx < pasosFlujo.length - 1 ? (
                        <button
                          onClick={() => irAPaso(pasosFlujo[pasoIdx + 1].id)}
                          className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-bold shadow-sm transition-all cursor-pointer"
                        >
                          Continuar al Paso {pasosFlujo[pasoIdx + 1].num}: {pasosFlujo[pasoIdx + 1].corto} →
                        </button>
                      ) : (
                        <div />
                      )}
                    </div>

                    {/* Modal para Clonar Horario a Reemplazante por Licencia Médica */}
                    {mostrarModalReemplazo && (
                      <ModalClonarReemplazo
                        isOpen={mostrarModalReemplazo}
                        onClose={() => setMostrarModalReemplazo(false)}
                        apiBaseUrl={apiBaseUrl}
                        profesorPreseleccionadoId={profesorReemplazoId}
                        onReemplazoCreado={async () => {
                          await cargarTodo();
                        }}
                      />
                    )}

                    {/* Modal Propio de Confirmación */}
                    {confirmModal && (
                      <ConfirmModal
                        isOpen={confirmModal.isOpen}
                        titulo={confirmModal.titulo}
                        mensaje={confirmModal.mensaje}
                        textoConfirmar={confirmModal.textoConfirmar}
                        variante={confirmModal.variante}
                        cargando={ejecutandoConfirm}
                        onCancel={() => setConfirmModal(null)}
                        onConfirm={async () => {
                          try {
                            setEjecutandoConfirm(true);
                            await confirmModal.onConfirm();
                          } finally {
                            setEjecutandoConfirm(false);
                            setConfirmModal(null);
                          }
                        }}
                      />
                    )}
                  </div>
                );
              };

              export default DashboardGestion;
