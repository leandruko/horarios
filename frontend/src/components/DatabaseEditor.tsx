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
  JornadaCurso,
  JornadaLaboral,
  TipoProfesor,
  formatearBloquesACronologico,
  formatearMinutos,
} from '../types/horario';

interface DatabaseEditorProps {
  apiBaseUrl?: string;
  onDataChange?: () => void;
  onGenerarHorario?: () => void;
  syncVersion?: number;
}

type TablaActiva = 'cargas' | 'profesores' | 'electivos' | 'cursos' | 'colaborativos' | 'materias';

export const DatabaseEditor: React.FC<DatabaseEditorProps> = ({
  apiBaseUrl = '/api-backend',
  onDataChange,
  onGenerarHorario,
  syncVersion = 0,
}) => {
  const yaCargoRef = useRef<boolean>(false);
  const [tabla, setTabla] = useState<TablaActiva>('cargas');
  const [busqueda, setBusqueda] = useState<string>('');
  const [filtroCursoId, setFiltroCursoId] = useState<string>('');
  const [filtroProfId, setFiltroProfId] = useState<string>('');
  const [filtroPieCarga, setFiltroPieCarga] = useState<'TODOS' | 'CON_PIE' | 'SIN_PIE'>('TODOS');
  const [ordenCargas, setOrdenCargas] = useState<
    'curso_asc' | 'asignatura_asc' | 'profesor_asc' | 'bloques_desc' | 'bloques_asc' | 'id_asc'
  >('curso_asc');

  const [filtroTipoProf, setFiltroTipoProf] = useState<'TODOS' | 'Regular' | 'PIE'>('TODOS');
  const [filtroEstadoProf, setFiltroEstadoProf] = useState<
    'TODOS' | 'EQUILIBRADO' | 'POR_ASIGNAR' | 'SOBREASIGNADO'
  >('TODOS');
  const [ordenProfesores, setOrdenProfesores] = useState<
    'nombre_asc' | 'nombre_desc' | 'contrato_desc' | 'asignadas_desc' | 'diferencia_desc' | 'tipo_asc'
  >('nombre_asc');

  const [filtroNivelCurso, setFiltroNivelCurso] = useState<string>('TODOS');
  const [ordenCursos, setOrdenCursos] = useState<'escolar_asc' | 'nombre_asc' | 'id_asc'>('escolar_asc');

  const [filtroAreaMateria, setFiltroAreaMateria] = useState<string>('TODAS');
  const [ordenMaterias, setOrdenMaterias] = useState<'nombre_asc' | 'nombre_desc' | 'area_asc'>('nombre_asc');

  const [cargando, setCargando] = useState<boolean>(false);
  const [guardandoId, setGuardandoId] = useState<string | null>(null);

  // Datos crudos editables en estado local
  const [profesores, setProfesores] = useState<Profesor[]>([]);
  const [cursos, setCursos] = useState<Curso[]>([]);
  const [materias, setMaterias] = useState<Materia[]>([]);
  const [cargas, setCargas] = useState<CargaAcademica[]>([]);
  const [bandas, setBandas] = useState<BandaElectiva[]>([]);
  const [grupos, setGrupos] = useState<GrupoColaborativo[]>([]);

  const mostrarAviso = (tipo: 'ok' | 'err', texto: string) => {
    if (tipo === 'ok') {
      toast.success(texto);
    } else {
      toast.error(texto);
    }
  };

  const cargarDatos = useCallback(async (silencioso = false) => {
    const mostrarLoader = !silencioso && !yaCargoRef.current;
    try {
      if (mostrarLoader) setCargando(true);
      const opts: RequestInit = { cache: 'no-store' };
      const resBoot = await fetch(`${apiBaseUrl}/dashboard/bootstrap`, opts);
      if (resBoot.ok) {
        const boot = await resBoot.json();
        if (Array.isArray(boot.profesores)) setProfesores(boot.profesores);
        if (Array.isArray(boot.cursos)) setCursos(boot.cursos);
        if (Array.isArray(boot.materias)) setMaterias(boot.materias);
        if (Array.isArray(boot.cargas)) setCargas(boot.cargas);
        if (Array.isArray(boot.bandas)) setBandas(boot.bandas);
        if (Array.isArray(boot.grupos)) setGrupos(boot.grupos);
        yaCargoRef.current = true;
        return;
      }

      const [rProf, rCur, rMat, rCar, rBan, rGru] = await Promise.all([
        fetch(`${apiBaseUrl}/profesores`, opts),
        fetch(`${apiBaseUrl}/cursos`, opts),
        fetch(`${apiBaseUrl}/materias`, opts),
        fetch(`${apiBaseUrl}/cargas-academicas`, opts),
        fetch(`${apiBaseUrl}/bandas-electivas`, opts),
        fetch(`${apiBaseUrl}/grupos-colaborativos`, opts),
      ]);
      if (rProf.ok) setProfesores(await rProf.json());
      if (rCur.ok) setCursos(await rCur.json());
      if (rMat.ok) setMaterias(await rMat.json());
      if (rCar.ok) setCargas(await rCar.json());
      if (rBan.ok) setBandas(await rBan.json());
      if (rGru.ok) setGrupos(await rGru.json());
      yaCargoRef.current = true;
    } catch (e: any) {
      if (!silencioso) mostrarAviso('err', 'Error al conectar con el backend.');
    } finally {
      if (mostrarLoader) setCargando(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    cargarDatos(false);
  }, [cargarDatos]);

  useEffect(() => {
    if (syncVersion > 0) {
      cargarDatos(true);
    }
  }, [syncVersion, cargarDatos]);

  // =========================================================================
  // 1. GUARDAR FILA DE CARGA ACADÉMICA
  // =========================================================================
  const handleGuardarCarga = async (c: CargaAcademica) => {
    try {
      setGuardandoId(`carga-${c.id}`);
      const res = await fetch(`${apiBaseUrl}/cargas-academicas/${c.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          curso_id: Number(c.curso_id),
          profesor_regular_id: Number(c.profesor_regular_id),
          profesor_pie_id: c.profesor_pie_id ? Number(c.profesor_pie_id) : null,
          asignatura: c.asignatura,
          bloques_totales: Number(c.bloques_totales),
          bloques_co_docencia: Number(c.bloques_co_docencia || 0),
          bloques_aula_recursos: Number(c.bloques_aula_recursos || 0),
          horas_colaborativo: Number(c.horas_colaborativo || 0),
          requiere_pie: Boolean(
            c.profesor_pie_id && (Number(c.bloques_co_docencia) > 0 || Number(c.bloques_aula_recursos) > 0)
          ),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Error al actualizar carga.');
      }
      mostrarAviso('ok', `Carga #${c.id} (${c.asignatura}) actualizada.`);
      await cargarDatos();
      onDataChange?.();
    } catch (e: any) {
      mostrarAviso('err', e.message);
    } finally {
      setGuardandoId(null);
    }
  };

  const handleCrearCargaRapida = async () => {
    if (!cursos.length || !profesores.length) return;
    const cursoDef = filtroCursoId ? Number(filtroCursoId) : cursos[0].id;
    try {
      const res = await fetch(`${apiBaseUrl}/cargas-academicas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          curso_id: cursoDef,
          profesor_regular_id: profesores[0].id,
          profesor_pie_id: null,
          asignatura: materias[0]?.nombre || 'Nueva Asignatura',
          bloques_totales: 4,
          bloques_co_docencia: 0,
          bloques_aula_recursos: 0,
          horas_colaborativo: 0,
          requiere_pie: false,
        }),
      });
      if (!res.ok) throw new Error('No se pudo crear la fila.');
      mostrarAviso('ok', 'Nueva fila de carga académica creada.');
      await cargarDatos();
    } catch (e: any) {
      mostrarAviso('err', e.message);
    }
  };

  const handleEliminarCarga = async (id: number) => {
    try {
      const res = await fetch(`${apiBaseUrl}/cargas-academicas/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Error al eliminar carga.');
      setCargas((prev) => prev.filter((item) => item.id !== id));
      mostrarAviso('ok', `Carga #${id} eliminada.`);
    } catch (e: any) {
      mostrarAviso('err', e.message);
    }
  };

  // =========================================================================
  // 2. GUARDAR FILA DE PROFESOR (EN HORAS Y MINUTOS + BLOQUES)
  // =========================================================================
  const handleGuardarProfesor = async (p: Profesor) => {
    try {
      setGuardandoId(`prof-${p.id}`);
      const res = await fetch(`${apiBaseUrl}/profesores/${p.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: p.nombre,
          tipo: p.tipo,
          horas_contrato: Number(p.horas_contrato),
          horas_ley_20903: Number(p.horas_ley_20903),
          horas_coordinacion: Number(p.horas_coordinacion),
          horas_atencion_apoderados: Number(p.horas_atencion_apoderados),
          horas_trabajo_pedagogico: Number(p.horas_trabajo_pedagogico),
          minutos_lectivos_manual: p.minutos_lectivos_manual ?? null,
          minutos_ley_20903: p.minutos_ley_20903 ?? Number(p.horas_ley_20903 || 0) * 60,
          minutos_coordinacion: p.minutos_coordinacion ?? Number(p.horas_coordinacion || 0) * 60,
          minutos_reunion_pie: p.minutos_reunion_pie ?? Number(p.horas_atencion_apoderados || 0) * 60,
          minutos_trabajo_pedagogico: p.minutos_trabajo_pedagogico ?? Number(p.horas_trabajo_pedagogico || 0) * 60,
          minutos_colaborativo_pie: p.minutos_colaborativo_pie ?? 0,
          minutos_recreo: p.minutos_recreo ?? 170,
          beneficio_epja_ingreso_tardio: p.beneficio_epja_ingreso_tardio === true,
          jornada_laboral: p.jornada_laboral || 'COMPLETA',
          bloques_no_disponibles: p.bloques_no_disponibles || null,
        }),
      });
      if (!res.ok) throw new Error('Error al guardar profesor.');
      mostrarAviso('ok', `Profesor "${p.nombre}" actualizado con su desglose en horas y minutos.`);
      await cargarDatos();
      onDataChange?.();
    } catch (e: any) {
      mostrarAviso('err', e.message);
    } finally {
      setGuardandoId(null);
    }
  };

  const handleAutoRellenarTodosBD = async () => {
    try {
      setCargando(true);
      const res = await fetch(`${apiBaseUrl}/profesores/auto-rellenar-todos`, { method: 'POST' });
      if (!res.ok) throw new Error('Error al auto-rellenar horas restantes.');
      mostrarAviso('ok', 'Horas y minutos restantes rellenados automáticamente con Trabajo Pedagógico para todos los profesores.');
      await cargarDatos();
      onDataChange?.();
    } catch (e: any) {
      mostrarAviso('err', e.message);
    } finally {
      setCargando(false);
    }
  };

  const handleCrearProfesorRapido = async () => {
    try {
      const res = await fetch(`${apiBaseUrl}/profesores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: 'Nuevo Docente',
          tipo: 'Regular',
          horas_contrato: 38,
          horas_ley_20903: 5,
          horas_coordinacion: 2,
          horas_atencion_apoderados: 1,
          horas_trabajo_pedagogico: 3,
          beneficio_epja_ingreso_tardio: false,
          jornada_laboral: 'COMPLETA',
          bloques_no_disponibles: null,
        }),
      });
      if (!res.ok) throw new Error('No se pudo crear el profesor.');
      mostrarAviso('ok', 'Nuevo profesor agregado.');
      await cargarDatos();
    } catch (e: any) {
      mostrarAviso('err', e.message);
    }
  };

  const handleEliminarProfesor = async (id: number) => {
    if (!confirm('¿Eliminar este profesor y sus cargas asociadas?')) return;
    try {
      await fetch(`${apiBaseUrl}/profesores/${id}`, { method: 'DELETE' });
      mostrarAviso('ok', 'Profesor eliminado.');
      await cargarDatos();
    } catch (e: any) {
      mostrarAviso('err', e.message);
    }
  };

  // =========================================================================
  // 3. GUARDAR BANDA ELECTIVA (3° y 4° MEDIO)
  // =========================================================================
  const handleGuardarBanda = async (b: BandaElectiva) => {
    try {
      setGuardandoId(`banda-${b.id}`);
      const res = await fetch(`${apiBaseUrl}/bandas-electivas/${b.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: b.nombre,
          bloques_semanales: Number(b.bloques_semanales),
          bloques_por_dia: Number(b.bloques_por_dia || 2),
          preferencia_horario: b.preferencia_horario,
          cursos_ids: b.cursos.map((c) => c.id),
          items: b.items.map((it) => ({
            profesor_id: Number(it.profesor_id),
            asignatura: it.asignatura,
            sala: it.sala || null,
          })),
        }),
      });
      if (!res.ok) throw new Error('Error al actualizar la banda electiva.');
      mostrarAviso('ok', `"${b.nombre}" guardada (${b.bloques_semanales} bloques/sem).`);
      await cargarDatos();
      onDataChange?.();
    } catch (e: any) {
      mostrarAviso('err', e.message);
    } finally {
      setGuardandoId(null);
    }
  };

  // =========================================================================
  // 4. GUARDAR FILA DE CURSO
  // =========================================================================
  const handleGuardarCurso = async (c: Curso) => {
    try {
      setGuardandoId(`curso-${c.id}`);
      const res = await fetch(`${apiBaseUrl}/cursos/${c.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: c.nombre,
          nivel: c.nivel,
          jornada: c.jornada || 'COMPLETA',
        }),
      });
      if (!res.ok) throw new Error('Error al actualizar curso.');
      mostrarAviso('ok', `Curso "${c.nombre}" actualizado.`);
      await cargarDatos();
    } catch (e: any) {
      mostrarAviso('err', e.message);
    } finally {
      setGuardandoId(null);
    }
  };

  // =========================================================================
  // 5. GUARDAR FILA DE MATERIA
  // =========================================================================
  const handleGuardarMateria = async (m: Materia) => {
    try {
      setGuardandoId(`mat-${m.id}`);
      const res = await fetch(`${apiBaseUrl}/materias/${m.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: m.nombre, area: m.area || 'General' }),
      });
      if (!res.ok) throw new Error('Error al actualizar materia.');
      mostrarAviso('ok', `Materia "${m.nombre}" actualizada.`);
      await cargarDatos();
    } catch (e: any) {
      mostrarAviso('err', e.message);
    } finally {
      setGuardandoId(null);
    }
  };

  // =========================================================================
  // 6. GUARDAR FILA DE GRUPO COLABORATIVO (DECRETO 170)
  // =========================================================================
  const handleGuardarGrupo = async (g: GrupoColaborativo) => {
    try {
      setGuardandoId(`grupo-${g.id}`);
      const res = await fetch(`${apiBaseUrl}/grupos-colaborativos/${g.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: g.nombre,
          bloques_semanales: Number(g.bloques_semanales),
          sala: g.sala || 'Sala de Profesores',
          profesores_ids: g.profesores ? g.profesores.map((p) => p.id) : [],
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Error al actualizar grupo colaborativo.');
      }
      mostrarAviso('ok', `Equipo Colaborativo "${g.nombre}" actualizado.`);
      await cargarDatos();
      onDataChange?.();
    } catch (e: any) {
      mostrarAviso('err', e.message);
    } finally {
      setGuardandoId(null);
    }
  };

  const handleEliminarGrupoBD = async (id: number) => {
    if (!confirm('¿Eliminar este grupo de trabajo colaborativo?')) return;
    try {
      const res = await fetch(`${apiBaseUrl}/grupos-colaborativos/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Error al eliminar grupo colaborativo.');
      mostrarAviso('ok', 'Grupo colaborativo eliminado.');
      await cargarDatos();
      onDataChange?.();
    } catch (e: any) {
      mostrarAviso('err', e.message);
    }
  };

  // Orden escolar chileno (Pre-Kínder -> Kínder -> 1° Básico..8° Básico -> 1° Medio..4° Medio)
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

  // Filtrado y ordenamiento rápido de Cargas Académicas
  const cargasFiltradas = cargas
    .filter((c) => {
      if (filtroCursoId && String(c.curso_id) !== filtroCursoId) return false;
      if (filtroProfId && String(c.profesor_regular_id) !== filtroProfId && String(c.profesor_pie_id || '') !== filtroProfId) {
        return false;
      }
      if (filtroPieCarga === 'CON_PIE' && !c.profesor_pie_id && !(c.bloques_co_docencia > 0 || c.bloques_aula_recursos > 0)) {
        return false;
      }
      if (filtroPieCarga === 'SIN_PIE' && (c.profesor_pie_id || c.bloques_co_docencia > 0 || c.bloques_aula_recursos > 0)) {
        return false;
      }
      if (!busqueda.trim()) return true;
      const q = busqueda.toLowerCase();
      return (
        c.asignatura.toLowerCase().includes(q) ||
        c.curso?.nombre.toLowerCase().includes(q) ||
        c.profesor_regular?.nombre.toLowerCase().includes(q) ||
        c.profesor_pie?.nombre?.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (ordenCargas === 'curso_asc') {
        const diffCurso = getOrdenEscolar(a.curso?.nombre) - getOrdenEscolar(b.curso?.nombre);
        if (diffCurso !== 0) return diffCurso;
        return a.asignatura.localeCompare(b.asignatura, 'es');
      }
      if (ordenCargas === 'asignatura_asc') {
        const diffAsig = a.asignatura.localeCompare(b.asignatura, 'es');
        if (diffAsig !== 0) return diffAsig;
        return getOrdenEscolar(a.curso?.nombre) - getOrdenEscolar(b.curso?.nombre);
      }
      if (ordenCargas === 'profesor_asc') {
        return (a.profesor_regular?.nombre || '').localeCompare(b.profesor_regular?.nombre || '', 'es');
      }
      if (ordenCargas === 'bloques_desc') return (b.bloques_totales || 0) - (a.bloques_totales || 0);
      if (ordenCargas === 'bloques_asc') return (a.bloques_totales || 0) - (b.bloques_totales || 0);
      return a.id - b.id;
    });

  // Filtrado y ordenamiento de Profesores
  const profesoresFiltrados = profesores
    .filter((p) => {
      if (filtroTipoProf !== 'TODOS' && p.tipo !== filtroTipoProf) return false;
      const diff = (p.total_horas_asignadas || 0) - (p.horas_contrato || 0);
      if (filtroEstadoProf === 'EQUILIBRADO' && diff !== 0) return false;
      if (filtroEstadoProf === 'POR_ASIGNAR' && diff >= 0) return false;
      if (filtroEstadoProf === 'SOBREASIGNADO' && diff <= 0) return false;
      if (!busqueda.trim()) return true;
      return p.nombre.toLowerCase().includes(busqueda.toLowerCase());
    })
    .sort((a, b) => {
      if (ordenProfesores === 'nombre_asc') return a.nombre.localeCompare(b.nombre, 'es');
      if (ordenProfesores === 'nombre_desc') return b.nombre.localeCompare(a.nombre, 'es');
      if (ordenProfesores === 'contrato_desc') return (b.horas_contrato || 0) - (a.horas_contrato || 0);
      if (ordenProfesores === 'asignadas_desc') return (b.total_horas_asignadas || 0) - (a.total_horas_asignadas || 0);
      if (ordenProfesores === 'diferencia_desc') {
        const diffA = (a.total_horas_asignadas || 0) - (a.horas_contrato || 0);
        const diffB = (b.total_horas_asignadas || 0) - (b.horas_contrato || 0);
        return diffB - diffA;
      }
      if (ordenProfesores === 'tipo_asc') return a.tipo.localeCompare(b.tipo, 'es');
      return a.id - b.id;
    });

  // Filtrado y ordenamiento de Cursos
  const cursosFiltrados = cursos
    .filter((c) => {
      if (filtroNivelCurso !== 'TODOS' && c.nivel !== filtroNivelCurso) return false;
      if (!busqueda.trim()) return true;
      return c.nombre.toLowerCase().includes(busqueda.toLowerCase());
    })
    .sort((a, b) => {
      if (ordenCursos === 'escolar_asc') return getOrdenEscolar(a.nombre) - getOrdenEscolar(b.nombre);
      if (ordenCursos === 'nombre_asc') return a.nombre.localeCompare(b.nombre, 'es');
      return a.id - b.id;
    });

  // Filtrado y ordenamiento de Materias
  const materiasFiltradas = materias
    .filter((m) => {
      if (filtroAreaMateria !== 'TODAS' && (m.area || 'General') !== filtroAreaMateria) return false;
      if (!busqueda.trim()) return true;
      return m.nombre.toLowerCase().includes(busqueda.toLowerCase()) || (m.area || '').toLowerCase().includes(busqueda.toLowerCase());
    })
    .sort((a, b) => {
      if (ordenMaterias === 'nombre_asc') return a.nombre.localeCompare(b.nombre, 'es');
      if (ordenMaterias === 'nombre_desc') return b.nombre.localeCompare(a.nombre, 'es');
      if (ordenMaterias === 'area_asc') {
        const dArea = (a.area || 'General').localeCompare(b.area || 'General', 'es');
        return dArea !== 0 ? dArea : a.nombre.localeCompare(b.nombre, 'es');
      }
      return a.id - b.id;
    });

  const profesoresRegulares = [...profesores]
    .filter((p) => p.tipo === 'Regular')
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const profesoresPie = [...profesores]
    .filter((p) => p.tipo === 'PIE')
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

  return (
    <div className="w-full max-w-[98%] mx-auto px-4 sm:px-6 py-4 space-y-4">
      {/* Cabecera del Editor */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <span>Editor Rápido de Base de Datos (Tipo Planilla)</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Edita directamente cualquier fila (Pre-Kínder a 4° Medio, Profesores y las 3 Bandas Electivas de 6 bloques) y guarda con un clic.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => cargarDatos(false)}
            disabled={cargando}
            className="px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 transition"
          >
            Recargar Tablas
          </button>
          {onGenerarHorario && (
            <button
              onClick={onGenerarHorario}
              className="px-4 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition"
            >
              Recalcular Horario Ahora
            </button>
          )}
        </div>
      </div>

      {/* Pestañas de Tablas + Barra de Filtros y Ordenamiento */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'cargas', label: `Cargas Académicas (${cargas.length})` },
              { id: 'electivos', label: `3 Bandas Electivas 3°/4° (${bandas.length})` },
              { id: 'colaborativos', label: `Colaborativos Dec. 170 (${grupos.length})` },
              { id: 'profesores', label: `Profesores (${profesores.length})` },
              { id: 'cursos', label: `Cursos (${cursos.length})` },
              { id: 'materias', label: `Materias (${materias.length})` },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTabla(t.id as TablaActiva)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                  tabla === t.id
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              placeholder="Buscar texto rápido..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              className="text-xs border border-slate-300 rounded-xl px-3 py-1.5 w-60 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {(busqueda ||
              filtroCursoId ||
              filtroProfId ||
              filtroPieCarga !== 'TODOS' ||
              filtroTipoProf !== 'TODOS' ||
              filtroEstadoProf !== 'TODOS' ||
              filtroNivelCurso !== 'TODOS' ||
              filtroAreaMateria !== 'TODAS') && (
              <button
                onClick={() => {
                  setBusqueda('');
                  setFiltroCursoId('');
                  setFiltroProfId('');
                  setFiltroPieCarga('TODOS');
                  setFiltroTipoProf('TODOS');
                  setFiltroEstadoProf('TODOS');
                  setFiltroNivelCurso('TODOS');
                  setFiltroAreaMateria('TODAS');
                }}
                className="px-2.5 py-1.5 text-[11px] font-bold rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 transition whitespace-nowrap"
              >
                ✕ Limpiar filtros
              </button>
            )}
          </div>
        </div>

        {/* Barra de Filtros y Orden según la Tabla Activa */}
        {tabla === 'cargas' && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase mr-1">Filtrar y Ordenar:</span>
            <select
              value={filtroCursoId}
              onChange={(e) => setFiltroCursoId(e.target.value)}
              className="border border-slate-300 rounded-xl px-2.5 py-1.5 bg-slate-50 text-slate-800 font-medium"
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
              value={filtroProfId}
              onChange={(e) => setFiltroProfId(e.target.value)}
              className="border border-slate-300 rounded-xl px-2.5 py-1.5 bg-slate-50 text-slate-800 font-medium max-w-56"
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
              value={filtroPieCarga}
              onChange={(e) => setFiltroPieCarga(e.target.value as any)}
              className="border border-slate-300 rounded-xl px-2.5 py-1.5 bg-slate-50 text-slate-800 font-medium"
            >
              <option value="TODOS">Todas (Con y Sin PIE)</option>
              <option value="CON_PIE">Solo con apoyo PIE</option>
              <option value="SIN_PIE">Solo aula regular (Sin PIE)</option>
            </select>

            <div className="flex items-center gap-1.5 ml-auto">
              <span className="text-[11px] font-bold text-indigo-700">⇅ Ordenar por:</span>
              <select
                value={ordenCargas}
                onChange={(e) => setOrdenCargas(e.target.value as any)}
                className="border border-indigo-300 rounded-xl px-2.5 py-1.5 bg-indigo-50/70 text-indigo-950 font-bold"
              >
                <option value="curso_asc">Curso (Pre-Kínder → 4° Medio)</option>
                <option value="asignatura_asc">Asignatura (A → Z)</option>
                <option value="profesor_asc">Profesor Titular (A → Z)</option>
                <option value="bloques_desc">Más bloques semanales primero</option>
                <option value="bloques_asc">Menos bloques semanales primero</option>
                <option value="id_asc">ID de registro (#)</option>
              </select>
            </div>
          </div>
        )}

        {tabla === 'profesores' && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase mr-1">Filtrar y Ordenar:</span>
            <select
              value={filtroTipoProf}
              onChange={(e) => setFiltroTipoProf(e.target.value as any)}
              className="border border-slate-300 rounded-xl px-2.5 py-1.5 bg-slate-50 text-slate-800 font-medium"
            >
              <option value="TODOS">Todos los tipos ({profesores.length})</option>
              <option value="Regular">Solo Docentes Regulares</option>
              <option value="PIE">Solo Educadoras PIE</option>
            </select>

            <select
              value={filtroEstadoProf}
              onChange={(e) => setFiltroEstadoProf(e.target.value as any)}
              className="border border-slate-300 rounded-xl px-2.5 py-1.5 bg-slate-50 text-slate-800 font-medium"
            >
              <option value="TODOS">Todos los estados de contrato</option>
              <option value="EQUILIBRADO">Equilibrados (Asignadas = Contrato)</option>
              <option value="POR_ASIGNAR">Con horas libres por asignar</option>
              <option value="SOBREASIGNADO">Sobreasignados</option>
            </select>

            <div className="flex items-center gap-1.5 ml-auto">
              <span className="text-[11px] font-bold text-indigo-700">⇅ Ordenar por:</span>
              <select
                value={ordenProfesores}
                onChange={(e) => setOrdenProfesores(e.target.value as any)}
                className="border border-indigo-300 rounded-xl px-2.5 py-1.5 bg-indigo-50/70 text-indigo-950 font-bold"
              >
                <option value="nombre_asc">Nombre Docente (A → Z)</option>
                <option value="nombre_desc">Nombre Docente (Z → A)</option>
                <option value="contrato_desc">Mayor Contrato (h) primero</option>
                <option value="asignadas_desc">Más Horas Asignadas primero</option>
                <option value="diferencia_desc">Mayor Sobrecarga / Diferencia</option>
                <option value="tipo_asc">Tipo (Regular / PIE)</option>
              </select>
            </div>
          </div>
        )}

        {tabla === 'cursos' && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase mr-1">Filtrar y Ordenar:</span>
            <select
              value={filtroNivelCurso}
              onChange={(e) => setFiltroNivelCurso(e.target.value)}
              className="border border-slate-300 rounded-xl px-2.5 py-1.5 bg-slate-50 text-slate-800 font-medium"
            >
              <option value="TODOS">Todos los niveles</option>
              <option value="Parvularia">Parvularia (Pre-Kínder / Kínder)</option>
              <option value="Basica">Educación Básica (1° a 8° Básico)</option>
              <option value="Media">Educación Media (1° a 4° Medio)</option>
            </select>

            <div className="flex items-center gap-1.5 ml-auto">
              <span className="text-[11px] font-bold text-indigo-700">⇅ Ordenar por:</span>
              <select
                value={ordenCursos}
                onChange={(e) => setOrdenCursos(e.target.value as any)}
                className="border border-indigo-300 rounded-xl px-2.5 py-1.5 bg-indigo-50/70 text-indigo-950 font-bold"
              >
                <option value="escolar_asc">Orden Escolar (Pre-Kínder → 4° Medio)</option>
                <option value="nombre_asc">Alfabético (A → Z)</option>
                <option value="id_asc">ID de registro (#)</option>
              </select>
            </div>
          </div>
        )}

        {tabla === 'materias' && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
            <span className="text-[11px] font-bold text-slate-500 uppercase mr-1">Filtrar y Ordenar:</span>
            <select
              value={filtroAreaMateria}
              onChange={(e) => setFiltroAreaMateria(e.target.value)}
              className="border border-slate-300 rounded-xl px-2.5 py-1.5 bg-slate-50 text-slate-800 font-medium"
            >
              <option value="TODAS">Todas las áreas</option>
              <option value="General">General</option>
              <option value="Científica">Científica</option>
              <option value="Humanista">Humanista</option>
              <option value="Artística">Artística</option>
              <option value="Tecnológica">Tecnológica</option>
            </select>

            <div className="flex items-center gap-1.5 ml-auto">
              <span className="text-[11px] font-bold text-indigo-700">⇅ Ordenar por:</span>
              <select
                value={ordenMaterias}
                onChange={(e) => setOrdenMaterias(e.target.value as any)}
                className="border border-indigo-300 rounded-xl px-2.5 py-1.5 bg-indigo-50/70 text-indigo-950 font-bold"
              >
                <option value="nombre_asc">Asignatura (A → Z)</option>
                <option value="nombre_desc">Asignatura (Z → A)</option>
                <option value="area_asc">Agrupar por Área</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* =====================================================================
          TABLA 1: CARGAS ACADÉMICAS (EDICIÓN EN LÍNEA)
         ===================================================================== */}
      {tabla === 'cargas' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700">
                Mostrando {cargasFiltradas.length} cargas académicas (1 bloque = 45 min)
              </span>
              {(() => {
                const sumaBlq = cargasFiltradas.reduce((acc, item) => acc + (item.bloques_totales || 0), 0);
                return (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                    Total listado: {sumaBlq} bloques ({formatearBloquesACronologico(sumaBlq)})
                  </span>
                );
              })()}
            </div>
            <button
              onClick={handleCrearCargaRapida}
              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition"
            >
              + Agregar Fila Rápida
            </button>
          </div>
          <div className="overflow-x-auto max-h-[65vh]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 text-slate-600 uppercase text-[10px] sticky top-0 z-10">
                <tr>
                  <th className="p-2.5 border-b">ID</th>
                  <th className="p-2.5 border-b">Curso</th>
                  <th className="p-2.5 border-b">Asignatura</th>
                  <th className="p-2.5 border-b">Profesor Titular</th>
                  <th className="p-2.5 border-b">Educador/a PIE</th>
                  <th className="p-2.5 border-b text-center min-w-[130px]">Bloques (45m)</th>
                  <th className="p-2.5 border-b text-center min-w-[130px]">Co-Docencia</th>
                  <th className="p-2.5 border-b text-center min-w-[130px]">Aula Rec. (AR)</th>
                  <th className="p-2.5 border-b text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cargasFiltradas.map((c) => (
                  <tr key={c.id} className="hover:bg-indigo-50/30">
                    <td className="p-2 font-mono text-slate-400">#{c.id}</td>
                    <td className="p-2">
                      <select
                        value={c.curso_id}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setCargas((prev) =>
                            prev.map((item) => (item.id === c.id ? { ...item, curso_id: val } : item))
                          );
                        }}
                        className="border border-slate-200 rounded-lg px-2 py-1 bg-white font-semibold text-slate-800 w-32"
                      >
                        {cursos.map((cur) => (
                          <option key={cur.id} value={cur.id}>
                            {cur.nombre}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        value={c.asignatura}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCargas((prev) =>
                            prev.map((item) => (item.id === c.id ? { ...item, asignatura: val } : item))
                          );
                        }}
                        className="border border-slate-200 rounded-lg px-2 py-1 w-48 font-medium text-slate-800"
                      />
                    </td>
                    <td className="p-2">
                      <select
                        value={c.profesor_regular_id}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setCargas((prev) =>
                            prev.map((item) =>
                              item.id === c.id ? { ...item, profesor_regular_id: val } : item
                            )
                          );
                        }}
                        className="border border-slate-200 rounded-lg px-2 py-1 bg-white w-52 text-slate-800"
                      >
                        <optgroup label="Docentes Regulares">
                          {profesoresRegulares.map((pr) => (
                            <option key={pr.id} value={pr.id}>
                              {pr.nombre}
                            </option>
                          ))}
                        </optgroup>
                        {profesoresPie.length > 0 && (
                          <optgroup label="Docentes PIE (Jefatura / Titular)">
                            {profesoresPie.map((pp) => (
                              <option key={pp.id} value={pp.id}>
                                {pp.nombre} [PIE]
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </td>
                    <td className="p-2">
                      <select
                        value={c.profesor_pie_id || ''}
                        onChange={(e) => {
                          const val = e.target.value ? Number(e.target.value) : null;
                          setCargas((prev) =>
                            prev.map((item) =>
                              item.id === c.id ? { ...item, profesor_pie_id: val } : item
                            )
                          );
                        }}
                        className="border border-slate-200 rounded-lg px-2 py-1 bg-white w-48 text-slate-700"
                      >
                        <option value="">— Sin PIE —</option>
                        {profesoresPie.map((pp) => (
                          <option key={pp.id} value={pp.id}>
                            {pp.nombre}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 text-center whitespace-nowrap min-w-[130px]">
                      <div className="flex flex-col items-center justify-center gap-0.5">
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={1}
                            max={14}
                            value={c.bloques_totales}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setCargas((prev) =>
                                prev.map((item) =>
                                  item.id === c.id ? { ...item, bloques_totales: val } : item
                                )
                              );
                            }}
                            className="border border-indigo-200 rounded-lg px-2 py-1 w-14 text-center font-bold text-indigo-700 bg-indigo-50/40"
                          />
                          <span className="text-[10px] font-bold text-indigo-900">blq</span>
                        </div>
                        <span className="text-[10px] font-semibold text-slate-500 whitespace-nowrap">
                          {formatearBloquesACronologico(c.bloques_totales)}
                        </span>
                      </div>
                    </td>
                    <td className="p-2 text-center whitespace-nowrap min-w-[130px]">
                      <div className="flex flex-col items-center justify-center gap-0.5">
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            max={10}
                            value={c.bloques_co_docencia}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setCargas((prev) =>
                                prev.map((item) =>
                                  item.id === c.id ? { ...item, bloques_co_docencia: val } : item
                                )
                              );
                            }}
                            className="border border-purple-200 rounded-lg px-2 py-1 w-14 text-center text-purple-700 font-bold bg-purple-50/40"
                          />
                          <span className="text-[10px] font-bold text-purple-900">blq</span>
                        </div>
                        {c.bloques_co_docencia > 0 ? (
                          <span className="text-[10px] font-semibold text-purple-700 whitespace-nowrap">
                            {formatearBloquesACronologico(c.bloques_co_docencia)}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-300">—</span>
                        )}
                      </div>
                    </td>
                    <td className="p-2 text-center whitespace-nowrap min-w-[130px]">
                      <div className="flex flex-col items-center justify-center gap-0.5">
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            max={10}
                            value={c.bloques_aula_recursos}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setCargas((prev) =>
                                prev.map((item) =>
                                  item.id === c.id ? { ...item, bloques_aula_recursos: val } : item
                                )
                              );
                            }}
                            className="border border-emerald-200 rounded-lg px-2 py-1 w-14 text-center text-emerald-700 font-bold bg-emerald-50/40"
                          />
                          <span className="text-[10px] font-bold text-emerald-900">blq</span>
                        </div>
                        {c.bloques_aula_recursos > 0 ? (
                          <span className="text-[10px] font-semibold text-emerald-700 whitespace-nowrap">
                            {formatearBloquesACronologico(c.bloques_aula_recursos)}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-300">—</span>
                        )}
                      </div>
                    </td>
                    <td className="p-2 text-right whitespace-nowrap space-x-1">
                      <button
                        onClick={() => handleGuardarCarga(c)}
                        disabled={guardandoId === `carga-${c.id}`}
                        className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-[11px] transition"
                      >
                        {guardandoId === `carga-${c.id}` ? '...' : 'Guardar'}
                      </button>
                      <button
                        onClick={() => handleEliminarCarga(c.id)}
                        className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg font-bold text-[11px] transition"
                      >
                        Eliminar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          TABLA 2: 3 BANDAS ELECTIVAS (3° Y 4° MEDIO COMPARTIDOS - 6 BLOQUES)
         ===================================================================== */}
      {tabla === 'electivos' && (
        <div className="space-y-4">
          <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 text-xs text-indigo-900">
            <p className="font-bold">
              Regla de Plan Diferenciado: 3° Medio y 4° Medio comparten las 3 Bandas de Electivos (6 bloques semanales cada una = 18 bloques en total).
            </p>
            <p className="mt-1 text-indigo-700">
              Cada estudiante elige 1 asignatura en la Banda 1, 1 en la Banda 2 y 1 en la Banda 3. Puedes editar los bloques semanales, horarios preferidos y las asignaturas/profesores de cada banda aquí mismo.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {bandas.map((b) => (
              <div
                key={b.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs flex flex-col justify-between space-y-3"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={b.nombre}
                      onChange={(e) => {
                        const val = e.target.value;
                        setBandas((prev) =>
                          prev.map((item) => (item.id === b.id ? { ...item, nombre: val } : item))
                        );
                      }}
                      className="font-extrabold text-sm text-slate-900 border border-slate-200 rounded-lg px-2.5 py-1 w-full"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">
                        Bloques / Semana
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={10}
                        value={b.bloques_semanales}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setBandas((prev) =>
                            prev.map((item) =>
                              item.id === b.id ? { ...item, bloques_semanales: val } : item
                            )
                          );
                        }}
                        className="mt-1 border border-slate-200 rounded-lg px-2.5 py-1 w-full font-bold text-indigo-700"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">
                        Franja Preferida
                      </label>
                      <select
                        value={b.preferencia_horario}
                        onChange={(e) => {
                          const val = e.target.value as 'PRIMERA_HORA' | 'ULTIMA_HORA' | 'LIBRE';
                          setBandas((prev) =>
                            prev.map((item) =>
                              item.id === b.id ? { ...item, preferencia_horario: val } : item
                            )
                          );
                        }}
                        className="mt-1 border border-slate-200 rounded-lg px-2 py-1 w-full bg-white font-semibold"
                      >
                        <option value="PRIMERA_HORA">Primera Hora (Mañana)</option>
                        <option value="LIBRE">Media Mañana / Libre</option>
                        <option value="ULTIMA_HORA">Última Hora (13:55 - 16:10)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase">
                        Distribución (Días / Sesión)
                      </label>
                      <select
                        value={b.bloques_por_dia === 3 ? 3 : 2}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setBandas((prev) =>
                            prev.map((item) =>
                              item.id === b.id ? { ...item, bloques_por_dia: val } : item
                            )
                          );
                        }}
                        className="mt-1 border border-slate-200 rounded-lg px-2 py-1 w-full bg-white font-semibold"
                      >
                        <option value={2}>{Math.ceil((b.bloques_semanales || 6) / 2)} días (2 blq/día)</option>
                        <option value={3}>{Math.ceil((b.bloques_semanales || 6) / 3)} días (3 blq/día)</option>
                      </select>
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200">
                    <span className="font-bold">Cursos agrupados: </span>
                    {b.cursos.map((c) => c.nombre).join(' + ')}
                  </div>

                  {/* Lista editable de electivos dentro de la banda */}
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-700 uppercase">
                        Asignaturas simultáneas en esta banda ({b.items.length})
                      </span>
                      <button
                        onClick={() => {
                          setBandas((prev) =>
                            prev.map((item) =>
                              item.id === b.id
                                ? {
                                    ...item,
                                    items: [
                                      ...item.items,
                                      {
                                        id: Date.now(),
                                        profesor_id: profesoresRegulares[0]?.id || 1,
                                        asignatura: 'Nuevo Electivo',
                                      },
                                    ],
                                  }
                                : item
                            )
                          );
                        }}
                        className="text-[11px] font-bold text-indigo-600 hover:underline"
                      >
                        + Añadir Electivo
                      </button>
                    </div>

                    {b.items.map((it, idx) => (
                      <div
                        key={idx}
                        className="p-2 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={it.asignatura}
                            onChange={(e) => {
                              const val = e.target.value;
                              setBandas((prev) =>
                                prev.map((bandaItem) =>
                                  bandaItem.id === b.id
                                    ? {
                                        ...bandaItem,
                                        items: bandaItem.items.map((sub, i) =>
                                          i === idx ? { ...sub, asignatura: val } : sub
                                        ),
                                      }
                                    : bandaItem
                                )
                              );
                            }}
                            className="border border-slate-200 rounded-lg px-2 py-1 w-full font-semibold text-slate-800 bg-white"
                          />
                          <button
                            onClick={() => {
                              setBandas((prev) =>
                                prev.map((bandaItem) =>
                                  bandaItem.id === b.id
                                    ? {
                                        ...bandaItem,
                                        items: bandaItem.items.filter((_, i) => i !== idx),
                                      }
                                    : bandaItem
                                )
                              );
                            }}
                            className="text-rose-500 hover:text-rose-700 px-1 font-bold"
                            title="Quitar asignatura de la banda"
                          >
                            ✕
                          </button>
                        </div>
                        <select
                          value={it.profesor_id}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setBandas((prev) =>
                              prev.map((bandaItem) =>
                                bandaItem.id === b.id
                                  ? {
                                      ...bandaItem,
                                      items: bandaItem.items.map((sub, i) =>
                                        i === idx ? { ...sub, profesor_id: val } : sub
                                      ),
                                    }
                                  : bandaItem
                              )
                            );
                          }}
                          className="border border-slate-200 rounded-lg px-2 py-1 w-full bg-white text-slate-700 text-[11px]"
                        >
                          <optgroup label="Docentes Regulares">
                            {profesoresRegulares.map((pr) => (
                              <option key={pr.id} value={pr.id}>
                                {pr.nombre}
                              </option>
                            ))}
                          </optgroup>
                          {profesoresPie.length > 0 && (
                            <optgroup label="Docentes PIE">
                              {profesoresPie.map((pp) => (
                                <option key={pp.id} value={pp.id}>
                                  {pp.nombre} [PIE]
                                </option>
                              ))}
                            </optgroup>
                          )}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>

                <button
                  onClick={() => handleGuardarBanda(b)}
                  disabled={guardandoId === `banda-${b.id}`}
                  className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition shadow-xs"
                >
                  {guardandoId === `banda-${b.id}` ? 'Guardando...' : 'Guardar Cambios de Banda'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          TABLA 3: PROFESORES (EDICIÓN EN LÍNEA)
         ===================================================================== */}
      {tabla === 'profesores' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700">
              Planta Docente ({profesoresFiltrados.length} profesores) — Edita en Horas y Minutos exactos (ej. 1h 05m, 2h 35m, 5h 30m, 2h 50m)
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={handleAutoRellenarTodosBD}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg transition"
                title="Rellena automáticamente las horas/minutos faltantes de todos los profesores con Trabajo Pedagógico y Recreo"
              >
                Auto-rellenar Horas Faltantes (Todos)
              </button>
              <button
                onClick={handleCrearProfesorRapido}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition"
              >
                + Nuevo Profesor
              </button>
            </div>
          </div>
          <div className="overflow-x-auto max-h-[65vh]">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 text-slate-700 uppercase text-[10px] sticky top-0 z-10 font-bold border-b border-slate-300">
                <tr>
                  <th className="p-2.5 border-b bg-slate-100">Nombre Docente</th>
                  <th className="p-2.5 border-b bg-slate-100">Tipo</th>
                  <th className="p-2.5 border-b text-center bg-indigo-50 text-indigo-900 border-x border-indigo-100">Contrato</th>
                  <th className="p-2.5 border-b text-center bg-blue-50 text-blue-900 border-r border-blue-100">Lectivas (Aula)</th>
                  <th className="p-2.5 border-b text-center bg-amber-50 text-amber-900 border-r border-amber-100">Ley 20.903</th>
                  <th className="p-2.5 border-b text-center bg-slate-50 text-slate-800 border-r border-slate-200">Coord.</th>
                  <th className="p-2.5 border-b text-center bg-purple-50 text-purple-900 border-r border-purple-100">Reunión PIE/Apod</th>
                  <th className="p-2.5 border-b text-center bg-teal-50 text-teal-900 border-r border-teal-100">Trab. Pedagógico</th>
                  <th className="p-2.5 border-b text-center bg-sky-50 text-sky-900 border-r border-sky-100">Colaborativo PIE</th>
                  <th className="p-2.5 border-b text-center bg-emerald-50 text-emerald-900 border-r border-emerald-100">Recreo</th>
                  <th className="p-2.5 border-b text-center bg-indigo-50 text-indigo-900 border-r border-indigo-100" title="Asiste a Consejo de Profesores (Martes 16:30 - 18:30). Desmarcar para docentes exentos (ej. Cristian Alegría)">Consejo</th>
                  <th className="p-2.5 border-b text-center bg-amber-50 text-amber-900 border-r border-amber-100" title="Activa entrada tardía (evita clases 08:00 a 09:30) para docentes con EPJA/Vespertina">EPJA Tardía</th>
                  <th className="p-2.5 border-b text-center bg-slate-100 border-r border-slate-200">Total / Estado</th>
                  <th className="p-2.5 border-b text-right bg-slate-100">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {profesoresFiltrados.map((p) => {
                  const minAula = p.minutos_aula_asignados ?? (p.horas_pedagogicas_asignadas || 0) * 45;
                  const minLey = p.minutos_ley_20903 ?? (p.horas_ley_20903 || 0) * 45;
                  const minCoord = p.minutos_coordinacion ?? (p.horas_coordinacion || 0) * 45;
                  const minReun = p.minutos_reunion_pie ?? (p.horas_atencion_apoderados || 0) * 45;
                  const minTrab = p.minutos_trabajo_pedagogico ?? (p.horas_trabajo_pedagogico || 0) * 45;
                  const minColab = p.minutos_colaborativo_pie ?? (p.minutos_colaborativo_calculados || 0);
                  const minRecreo = p.minutos_recreo ?? 170;
                  const minTotal = minAula + minLey + minCoord + minReun + minTrab + minColab + minRecreo;
                  const minContrato = (p.horas_contrato || 0) * 60;
                  const minDif = minTotal - minContrato;

                  const celdaHM = (
                    minutosVal: number,
                    colorTema: 'amber' | 'slate' | 'purple' | 'teal' | 'sky' | 'emerald',
                    onUpdate: (nuevoMin: number) => void
                  ) => {
                    const h = Math.floor(Math.max(0, minutosVal) / 60);
                    const m = Math.max(0, minutosVal) % 60;
                    
                    const borderCls =
                      colorTema === 'amber'
                        ? 'border-amber-300 focus:border-amber-500'
                        : colorTema === 'purple'
                          ? 'border-purple-300 focus:border-purple-500'
                          : colorTema === 'teal'
                            ? 'border-teal-300 focus:border-teal-500'
                            : colorTema === 'sky'
                              ? 'border-sky-300 focus:border-sky-500'
                              : colorTema === 'emerald'
                                ? 'border-emerald-300 focus:border-emerald-500'
                                : 'border-slate-300 focus:border-slate-500';

                    return (
                      <div className="inline-flex items-center gap-0.5 bg-white px-1 py-0.5 rounded-lg border border-slate-200/80 shadow-2xs">
                        <input
                          type="number"
                          min={0}
                          max={40}
                          value={h}
                          onChange={(e) => onUpdate(Math.max(0, Number(e.target.value)) * 60 + m)}
                          className={`border ${borderCls} rounded px-1 py-0.5 w-9 text-center font-bold text-slate-800 bg-white`}
                        />
                        <span className="text-[10px] font-bold text-slate-500">h</span>
                        <input
                          type="number"
                          min={0}
                          max={59}
                          step={5}
                          value={m}
                          onChange={(e) => onUpdate(h * 60 + Math.max(0, Math.min(59, Number(e.target.value))))}
                          className={`border ${borderCls} rounded px-1 py-0.5 w-9 text-center font-semibold text-slate-700 bg-white`}
                        />
                        <span className="text-[10px] font-bold text-slate-500">m</span>
                      </div>
                    );
                  };

                  return (
                    <tr key={p.id} className="hover:bg-slate-50 transition-colors">
                      <td className="p-2">
                        <input
                          type="text"
                          value={p.nombre}
                          onChange={(e) => {
                            const val = e.target.value;
                            setProfesores((prev) =>
                              prev.map((item) => (item.id === p.id ? { ...item, nombre: val } : item))
                            );
                          }}
                          className="border border-slate-200 rounded-lg px-2 py-1 w-52 font-semibold text-slate-800"
                        />
                      </td>
                      <td className="p-2">
                        <select
                          value={p.tipo}
                          onChange={(e) => {
                            const val = e.target.value as TipoProfesor;
                            setProfesores((prev) =>
                              prev.map((item) => (item.id === p.id ? { ...item, tipo: val } : item))
                            );
                          }}
                          className={`border rounded-lg px-2 py-1 font-bold text-xs ${
                            p.tipo === 'PIE'
                              ? 'border-purple-300 bg-purple-50 text-purple-900'
                              : 'border-blue-300 bg-blue-50 text-blue-900'
                          }`}
                        >
                          <option value="Regular">Regular</option>
                          <option value="PIE">PIE</option>
                        </select>
                      </td>
                      <td className="p-2 text-center bg-indigo-50/40 border-x border-indigo-100/70">
                        <div className="inline-flex items-center gap-0.5">
                          <input
                            type="number"
                            min={1}
                            max={44}
                            value={p.horas_contrato}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setProfesores((prev) =>
                                prev.map((item) =>
                                  item.id === p.id ? { ...item, horas_contrato: val } : item
                                )
                              );
                            }}
                            className="border border-indigo-300 bg-white rounded-lg px-1.5 py-1 w-12 text-center font-black text-indigo-700 shadow-2xs"
                          />
                          <span className="text-[11px] font-bold text-indigo-800">h</span>
                        </div>
                      </td>
                      <td className="p-2 text-center whitespace-nowrap bg-blue-50/40 border-r border-blue-100/70">
                        <span className="font-bold text-blue-950 block">{formatearMinutos(minAula)}</span>
                        <span className="text-[10px] font-semibold text-blue-700">
                          {p.horas_pedagogicas_asignadas || 0} blq
                        </span>
                      </td>
                      <td className="p-2 text-center bg-amber-50/40 border-r border-amber-100/70">
                        {celdaHM(minLey, 'amber', (nuevo) =>
                          setProfesores((prev) =>
                            prev.map((item) =>
                              item.id === p.id
                                ? { ...item, minutos_ley_20903: nuevo, horas_ley_20903: Math.round(nuevo / 45) }
                                : item
                            )
                          )
                        )}
                      </td>
                      <td className="p-2 text-center bg-slate-50/80 border-r border-slate-200/70">
                        {celdaHM(minCoord, 'slate', (nuevo) =>
                          setProfesores((prev) =>
                            prev.map((item) =>
                              item.id === p.id
                                ? { ...item, minutos_coordinacion: nuevo, horas_coordinacion: Math.round(nuevo / 45) }
                                : item
                            )
                          )
                        )}
                      </td>
                      <td className="p-2 text-center bg-purple-50/40 border-r border-purple-100/70">
                        {celdaHM(minReun, 'purple', (nuevo) =>
                          setProfesores((prev) =>
                            prev.map((item) =>
                              item.id === p.id
                                ? { ...item, minutos_reunion_pie: nuevo, horas_atencion_apoderados: Math.round(nuevo / 45) }
                                : item
                            )
                          )
                        )}
                      </td>
                      <td className="p-2 text-center bg-teal-50/50 border-r border-teal-100/70">
                        {celdaHM(minTrab, 'teal', (nuevo) =>
                          setProfesores((prev) =>
                            prev.map((item) =>
                              item.id === p.id
                                ? { ...item, minutos_trabajo_pedagogico: nuevo, horas_trabajo_pedagogico: Math.round(nuevo / 45) }
                                : item
                            )
                          )
                        )}
                      </td>
                      <td className="p-2 text-center bg-sky-50/40 border-r border-sky-100/70">
                        {celdaHM(minColab, 'sky', (nuevo) =>
                          setProfesores((prev) =>
                            prev.map((item) =>
                              item.id === p.id ? { ...item, minutos_colaborativo_pie: nuevo } : item
                            )
                          )
                        )}
                      </td>
                      <td className="p-2 text-center bg-emerald-50/40 border-r border-emerald-100/70">
                        {celdaHM(minRecreo, 'emerald', (nuevo) =>
                          setProfesores((prev) =>
                            prev.map((item) =>
                              item.id === p.id ? { ...item, minutos_recreo: nuevo } : item
                            )
                          )
                        )}
                      </td>
                      <td className="p-2 text-center bg-indigo-50/40 border-r border-indigo-100/70" title="Asiste a Consejo de Profesores (Martes 16:30 - 18:30)">
                        <input
                          type="checkbox"
                          checked={p.asiste_consejo_profesores !== false}
                          onChange={(e) => {
                            const val = e.target.checked;
                            setProfesores((prev) =>
                              prev.map((item) =>
                                item.id === p.id ? { ...item, asiste_consejo_profesores: val } : item
                              )
                            );
                          }}
                          className="rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                      </td>
                      <td className="p-2 text-center bg-amber-50/40 border-r border-amber-100/70" title="Activar beneficio de entrada tardía EPJA">
                        <input
                          type="checkbox"
                          checked={p.beneficio_epja_ingreso_tardio === true}
                          onChange={(e) => {
                            const val = e.target.checked;
                            setProfesores((prev) =>
                              prev.map((item) =>
                                item.id === p.id ? { ...item, beneficio_epja_ingreso_tardio: val } : item
                              )
                            );
                          }}
                          className="rounded text-amber-600 focus:ring-amber-500 cursor-pointer"
                        />
                      </td>
                      <td className="p-2 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold text-[11px] whitespace-nowrap ${
                            minDif === 0
                              ? 'bg-emerald-100 text-emerald-800'
                              : minDif < 0
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-700'
                          }`}
                        >
                          {formatearMinutos(minTotal)} / {p.horas_contrato}h
                        </span>
                      </td>
                      <td className="p-2 text-right whitespace-nowrap space-x-1">
                        <button
                          onClick={() => {
                            const otros = minAula + minLey + minCoord + minReun + minColab + minRecreo;
                            const saldo = Math.max(0, minContrato - otros);
                            setProfesores((prev) =>
                              prev.map((item) =>
                                item.id === p.id
                                  ? {
                                      ...item,
                                      minutos_trabajo_pedagogico: saldo,
                                      horas_trabajo_pedagogico: Math.min(6, Math.round(saldo / 45)),
                                    }
                                  : item
                              )
                            );
                          }}
                          className="px-2 py-1 bg-amber-100 hover:bg-amber-200 text-amber-900 rounded-lg font-bold text-[10px]"
                          title="Calcular saldo restante y colocarlo en Trabajo Pedagógico"
                        >
                          Rellenar
                        </button>
                        <button
                          onClick={() => handleGuardarProfesor(p)}
                          disabled={guardandoId === `prof-${p.id}`}
                          className="px-2.5 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-[11px]"
                        >
                          Guardar
                        </button>
                        <button
                          onClick={() => handleEliminarProfesor(p.id)}
                          className="px-2 py-1 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg font-bold text-[11px]"
                        >
                          Eliminar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          TABLA 4: CURSOS (PRE-KÍNDER A 4° MEDIO SIN A/B)
         ===================================================================== */}
      {tabla === 'cursos' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-3 bg-slate-50 border-b border-slate-200">
            <span className="text-xs font-bold text-slate-700">
              Cursos del Establecimiento ({cursosFiltrados.length} de {cursos.length} cursos únicos de Pre-Kínder a 4° Medio)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 text-slate-600 uppercase text-[10px]">
                <tr>
                  <th className="p-2.5 border-b">ID</th>
                  <th className="p-2.5 border-b">Nombre del Curso</th>
                  <th className="p-2.5 border-b">Nivel</th>
                  <th className="p-2.5 border-b">Jornada</th>
                  <th className="p-2.5 border-b text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cursosFiltrados.map((c) => (
                  <tr key={c.id} className="hover:bg-indigo-50/30">
                    <td className="p-2 font-mono text-slate-400">#{c.id}</td>
                    <td className="p-2">
                      <input
                        type="text"
                        value={c.nombre}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCursos((prev) =>
                            prev.map((item) => (item.id === c.id ? { ...item, nombre: val } : item))
                          );
                        }}
                        className="border border-slate-200 rounded-lg px-2.5 py-1 font-bold text-slate-800"
                      />
                    </td>
                    <td className="p-2">
                      <select
                        value={c.nivel}
                        onChange={(e) => {
                          const val = e.target.value as NivelCurso;
                          setCursos((prev) =>
                            prev.map((item) => (item.id === c.id ? { ...item, nivel: val } : item))
                          );
                        }}
                        className="border border-slate-200 rounded-lg px-2.5 py-1 bg-white"
                      >
                        <option value="Parvularia">Parvularia</option>
                        <option value="Basica">Básica</option>
                        <option value="Media">Media</option>
                      </select>
                    </td>
                    <td className="p-2">
                      <select
                        value={c.jornada || 'COMPLETA'}
                        onChange={(e) => {
                          const val = e.target.value as JornadaCurso;
                          setCursos((prev) =>
                            prev.map((item) => (item.id === c.id ? { ...item, jornada: val } : item))
                          );
                        }}
                        className="border border-slate-200 rounded-lg px-2.5 py-1 bg-white"
                      >
                        <option value="COMPLETA">COMPLETA (Bloques 1 a 9)</option>
                        <option value="MAÑANA">MAÑANA (Bloques 1 a 6)</option>
                        <option value="TARDE">TARDE (Bloques 7 a 10)</option>
                      </select>
                    </td>
                    <td className="p-2 text-right">
                      <button
                        onClick={() => handleGuardarCurso(c)}
                        className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-[11px]"
                      >
                        Guardar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          TABLA 5: CATÁLOGO DE MATERIAS
         ===================================================================== */}
      {tabla === 'materias' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-3 bg-slate-50 border-b border-slate-200">
            <span className="text-xs font-bold text-slate-700">
              Catálogo de Asignaturas ({materiasFiltradas.length} de {materias.length} materias)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 text-slate-600 uppercase text-[10px]">
                <tr>
                  <th className="p-2.5 border-b">ID</th>
                  <th className="p-2.5 border-b">Asignatura</th>
                  <th className="p-2.5 border-b">Área</th>
                  <th className="p-2.5 border-b text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {materiasFiltradas.map((m) => (
                  <tr key={m.id} className="hover:bg-indigo-50/30">
                    <td className="p-2 font-mono text-slate-400">#{m.id}</td>
                    <td className="p-2">
                      <input
                        type="text"
                        value={m.nombre}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMaterias((prev) =>
                            prev.map((item) => (item.id === m.id ? { ...item, nombre: val } : item))
                          );
                        }}
                        className="border border-slate-200 rounded-lg px-2.5 py-1 w-72 font-semibold text-slate-800"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        value={m.area || 'General'}
                        onChange={(e) => {
                          const val = e.target.value;
                          setMaterias((prev) =>
                            prev.map((item) => (item.id === m.id ? { ...item, area: val } : item))
                          );
                        }}
                        className="border border-slate-200 rounded-lg px-2.5 py-1 w-40"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <button
                        onClick={() => handleGuardarMateria(m)}
                        className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-[11px]"
                      >
                        Guardar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =====================================================================
          TABLA 6: EQUIPOS COLABORATIVOS (DECRETO 170)
         ===================================================================== */}
      {tabla === 'colaborativos' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-bold text-slate-800 block">
                Equipos de Trabajo Colaborativo ({grupos.length} equipos registrados)
              </span>
              <span className="text-[11px] text-slate-500">
                Edita en línea el nombre del equipo, bloques semanales, sala de reunión y la nómina de docentes integrantes.
              </span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-100 text-slate-600 uppercase text-[10px]">
                <tr>
                  <th className="p-2.5 border-b w-12 text-center">ID</th>
                  <th className="p-2.5 border-b w-72">Nombre del Equipo</th>
                  <th className="p-2.5 border-b w-24 text-center">Bloques</th>
                  <th className="p-2.5 border-b w-56">Espacio / Sala</th>
                  <th className="p-2.5 border-b">Docentes Miembros ({profesores.length} disponibles)</th>
                  <th className="p-2.5 border-b text-right w-36">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {grupos
                  .filter(
                    (g) =>
                      !busqueda.trim() ||
                      g.nombre.toLowerCase().includes(busqueda.toLowerCase()) ||
                      (g.sala && g.sala.toLowerCase().includes(busqueda.toLowerCase())) ||
                      g.profesores?.some((p) => p.nombre.toLowerCase().includes(busqueda.toLowerCase()))
                  )
                  .map((g) => (
                    <tr key={g.id} className="hover:bg-slate-50/70 align-top">
                      <td className="p-2.5 font-mono text-slate-400 text-center">#{g.id}</td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={g.nombre}
                          onChange={(e) => {
                            const val = e.target.value;
                            setGrupos((prev) =>
                              prev.map((item) => (item.id === g.id ? { ...item, nombre: val } : item))
                            );
                          }}
                          className="border border-slate-200 rounded-lg px-2.5 py-1.5 w-full font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </td>
                      <td className="p-2.5 text-center">
                        <input
                          type="number"
                          min={1}
                          max={6}
                          value={g.bloques_semanales}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setGrupos((prev) =>
                              prev.map((item) => (item.id === g.id ? { ...item, bloques_semanales: val } : item))
                            );
                          }}
                          className="border border-slate-200 rounded-lg px-2 py-1.5 w-16 text-center font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={g.sala || ''}
                          placeholder="Sala de Profesores"
                          onChange={(e) => {
                            const val = e.target.value;
                            setGrupos((prev) =>
                              prev.map((item) => (item.id === g.id ? { ...item, sala: val } : item))
                            );
                          }}
                          className="border border-slate-200 rounded-lg px-2.5 py-1.5 w-full text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </td>
                      <td className="p-2.5">
                        <div className="max-h-36 overflow-y-auto p-2 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                          {profesores.map((p) => {
                            const pertenece = g.profesores?.some((pr) => pr.id === p.id);
                            return (
                              <label key={p.id} className="flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer hover:text-slate-900">
                                <input
                                  type="checkbox"
                                  checked={pertenece}
                                  onChange={(e) => {
                                    setGrupos((prev) =>
                                      prev.map((item) => {
                                        if (item.id !== g.id) return item;
                                        const actual = item.profesores || [];
                                        const nuevos = e.target.checked
                                          ? [...actual, p]
                                          : actual.filter((pr) => pr.id !== p.id);
                                        return { ...item, profesores: nuevos };
                                      })
                                    );
                                  }}
                                  className="w-3.5 h-3.5 rounded text-indigo-600 focus:ring-indigo-500"
                                />
                                <span className="truncate">{p.nombre}</span>
                                <span className={`text-[9px] px-1 py-0.2 rounded ${p.tipo === 'PIE' ? 'bg-purple-100 text-purple-800 font-bold' : 'bg-slate-200 text-slate-600'}`}>
                                  {p.tipo}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                        <span className="text-[10px] text-slate-400 mt-1 block">
                          {g.profesores?.length || 0} docente(s) seleccionados
                        </span>
                      </td>
                      <td className="p-2.5 text-right space-x-1.5">
                        <button
                          onClick={() => handleGuardarGrupo(g)}
                          disabled={guardandoId === `grupo-${g.id}`}
                          className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg font-semibold text-xs transition cursor-pointer"
                        >
                          {guardandoId === `grupo-${g.id}` ? '...' : 'Guardar'}
                        </button>
                        <button
                          onClick={() => handleEliminarGrupoBD(g.id)}
                          className="px-2.5 py-1.5 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg text-xs font-medium border border-slate-200 transition cursor-pointer"
                        >
                          Eliminar
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default DatabaseEditor;

