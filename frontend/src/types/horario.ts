// frontend/src/types/horario.ts

export type NivelCurso = 'Parvularia' | 'Basica' | 'Media' | 'EPJA';
export type JornadaCurso = 'MAÑANA' | 'TARDE' | 'COMPLETA' | 'VESPERTINA';
export type JornadaLaboral = 'COMPLETA' | 'MAÑANA' | 'TARDE' | 'VESPERTINA';
export type TipoProfesor = 'Regular' | 'PIE';
export type TipoActividadHorario =
  | 'CLASE_REGULAR'
  | 'CO_DOCENCIA'
  | 'AULA_RECURSOS'
  | 'ELECTIVO'
  | 'TRABAJO_COLABORATIVO'
  | 'LEY_20903'
  | 'REUNION_COORDINACION'
  | 'ATENCION_APODERADOS'
  | 'TRABAJO_PEDAGOGICO'
  | 'CONSEJO_PROFESORES'
  | 'CONSEJO_PARVULARIA'
  | 'TURNO_PATIO'
  | 'REFUERZO_PEDAGOGICO'
  | 'DISPONIBILIDAD_REEMPLAZO';

export const MINUTOS_POR_BLOQUE = 45;

export function formatearMinutos(minutos: number): string {
  const signo = minutos < 0 ? '-' : '';
  const absMin = Math.abs(Math.round(minutos));
  if (absMin === 0) return '0m';
  const h = Math.floor(absMin / 60);
  const m = absMin % 60;
  if (h > 0 && m > 0) return `${signo}${h}h ${m.toString().padStart(2, '0')}m`;
  if (h > 0) return `${signo}${h}h 00m`;
  return `${signo}${m} min`;
}

export function formatearBloquesACronologico(bloques: number): string {
  return formatearMinutos((bloques || 0) * MINUTOS_POR_BLOQUE);
}

export interface Profesor {
  id: number;
  nombre: string;
  tipo: TipoProfesor;
  jornada_laboral?: JornadaLaboral;
  bloques_no_disponibles?: string;
  beneficio_epja_ingreso_tardio?: boolean;
  asiste_consejo_profesores?: boolean;
  horas_contrato: number;
  horas_ley_20903: number;
  horas_coordinacion: number;
  horas_atencion_apoderados: number;
  horas_trabajo_pedagogico: number;
  minutos_lectivos_manual?: number | null;
  minutos_ley_20903?: number;
  minutos_coordinacion?: number;
  minutos_reunion_pie?: number;
  minutos_trabajo_pedagogico?: number;
  minutos_colaborativo_pie?: number;
  minutos_recreo?: number;
  horas_pedagogicas_asignadas?: number;
  bloques_colaborativos_asignados?: number;
  total_horas_asignadas?: number;
  diferencia_contrato?: number;
  minutos_aula_asignados?: number;
  minutos_colaborativo_calculados?: number;
  minutos_totales_asignados?: number;
  minutos_contrato?: number;
  minutos_diferencia?: number;
  bloques_contrato_equivalentes?: number;
  tiempo_aula_formato?: string;
  tiempo_total_formato?: string;
  tiempo_diferencia_formato?: string;
}

export interface Curso {
  id: number;
  nombre: string;
  nivel: NivelCurso;
  jornada?: JornadaCurso;
}

export interface Materia {
  id: number;
  nombre: string;
  area?: string;
}

export interface CargaAcademica {
  id: number;
  curso_id: number;
  profesor_regular_id: number;
  profesor_pie_id?: number | null;
  asignatura: string;
  bloques_totales: number;
  bloques_co_docencia: number;
  bloques_aula_recursos: number;
  horas_colaborativo: number;
  requiere_pie: boolean;
  bloques_requeridos?: number;
  profesor_regular?: Profesor;
  profesor_pie?: Profesor | null;
  curso?: Curso;
}

export interface GrupoColaborativo {
  id: number;
  nombre: string;
  bloques_semanales: number;
  sala?: string | null;
  profesores: Profesor[];
}

export interface BandaElectivaItem {
  id: number;
  profesor_id: number;
  asignatura: string;
  sala?: string | null;
  profesor?: Profesor;
}

export interface BandaElectiva {
  id: number;
  nombre: string;
  bloques_semanales: number;
  bloques_por_dia?: number;
  preferencia_horario: 'PRIMERA_HORA' | 'ULTIMA_HORA' | 'LIBRE';
  cursos: Curso[];
  items: BandaElectivaItem[];
}

export interface HorarioItemDetallado {
  id: number;
  carga_academica_id?: number | null;
  banda_electiva_id?: number | null;
  grupo_colaborativo_id?: number | null;
  dia: string;
  bloque: string;
  posicion_anterior_dia?: string | null;
  posicion_anterior_bloque?: string | null;
  tipo_actividad: TipoActividadHorario;
  titulo: string;
  sala?: string | null;
  bloque_fijo?: boolean;
  asignatura?: string;
  curso_id?: number | null;
  curso_nombre?: string | null;
  curso_nivel?: NivelCurso | 'General';
  profesor_regular_id?: number | null;
  profesor_regular_nombre?: string | null;
  profesor_pie_id?: number | null;
  profesor_pie_nombre?: string | null;
  requiere_pie: boolean;
  cursos_ids?: number[];
  profesores_nombres?: string[];
}

export interface GenerarHorarioResponse {
  status: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'EMPTY' | string;
  message: string;
  total_bloques_programados: number;
  total_cargas: number;
  horarios: HorarioItemDetallado[];
}

export interface ResumenEstadisticas {
  total_profesores: number;
  profesores_regulares: number;
  profesores_pie: number;
  total_cursos: number;
  cursos_parvularia?: number;
  cursos_basica: number;
  cursos_media: number;
  cursos_epja: number;
  total_materias: number;
  total_cargas: number;
  cargas_pie: number;
  total_bandas_electivas?: number;
  total_grupos_colaborativos?: number;
  total_bloques_demandados: number;
  total_bloques_programados: number;
}

export interface RecomendacionItem {
  id: string;
  categoria: string;
  titulo: string;
  descripcion: string;
  impacto: 'ALTO' | 'MEDIO' | 'OPTIMIZADO';
  accion_sugerida: string;
  tipo_accion: 'COMPACTAR_VENTANAS' | 'EQUILIBRAR_HORAS' | 'OPTIMIZAR_SOLVER' | 'VER_GRILLA' | 'REEMPLAZO' | 'INFO';
  afectados: string[];
}

export interface RecomendacionesResponse {
  score_rendimiento_global: number;
  nivel: 'EXCELENTE' | 'BUENO' | 'MEJORABLE' | 'SIN_HORARIO';
  resumen: string;
  total_recomendaciones: number;
  prioridad_alta: number;
  prioridad_media: number;
  optimizaciones_activas: number;
  recomendaciones: RecomendacionItem[];
  kpis: {
    total_bloques_programados?: number;
    total_docentes_evaluados?: number;
    docentes_con_dias_libres?: number;
    docentes_con_dias_cortos?: number;
    total_ventanas_colegio?: number;
    bloques_separados_90m?: number;
  };
}

export interface PrechequeoProblema {
  severidad: 'ERROR' | 'ADVERTENCIA';
  categoria: 'CURSO' | 'DOCENTE' | 'ELECTIVO' | 'BLOQUE_FIJO' | 'PIE' | string;
  titulo: string;
  detalle: string;
  solucion: string;
  seccion_destino: 'cursos' | 'docentes' | 'cargas' | 'electivos' | 'horarios' | string;
  entidad_id?: number | null;
}

export interface PrechequeoResponse {
  factible_preliminar: boolean;
  total_errores: number;
  total_advertencias: number;
  bloques_fijos_count: number;
  errores_criticos: string[];
  advertencias: string[];
  problemas: PrechequeoProblema[];
}
