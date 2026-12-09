export interface ResumenPilar {
  nombre: string;
  normativa: string;
  porcentaje_cumplimiento: number;
  docentes_conformes?: number;
  total_docentes?: number;
  cursos_conformes?: number;
  total_cursos?: number;
  grupos_conformes?: number;
  total_grupos?: number;
  total_bloques_co_docencia?: number;
  total_bloques_aula_recursos?: number;
  profesores_participantes?: number;
  total_profesores?: number;
  dia_bloque?: string;
  estado: string;
}

export interface AlertaNormativa {
  pilar: string;
  tipo: string;
  docente?: string;
  curso?: string;
  grupo?: string;
  detalle: string;
  severidad: 'ALTA' | 'MEDIA' | 'CRITICA';
}

export interface DetalleDocenteNormativa {
  profesor_id: number;
  nombre: string;
  tipo: string;
  horas_contrato: number;
  bloques_aula: number;
  bloques_no_lectivos: number;
  total_bloques: number;
  max_aula_legal_bloques: number;
  porcentaje_aula: number;
  cumple_ley_20903: boolean;
  estado: string;
  observacion: string;
}

export interface DetalleCursoNormativa {
  curso_id: number;
  nombre: string;
  nivel: string;
  jornada: string;
  bloques_programados: number;
  bloques_oficiales_mineduc: number;
  cobertura_porcentaje: number;
  huecos_estudiantes: number;
  cumple_plan: boolean;
}

export interface DetalleGrupoPieNormativa {
  grupo_id: number;
  nombre: string;
  bloques_programados: number;
  bloques_requeridos: number;
  total_docentes: number;
  cumple: boolean;
  horario: string;
}

export interface AuditoriaNormativaResponse {
  fecha_emision: string;
  institucion: string;
  score_global: number;
  estado_certificacion: string;
  nivel_riesgo: string;
  resumen_pilares: {
    ley_20903: ResumenPilar;
    planes_mineduc: ResumenPilar;
    decreto_170: ResumenPilar;
    consejo_profesores: ResumenPilar;
  };
  alertas_criticas: AlertaNormativa[];
  recomendaciones_utp: string[];
  detalle_docentes: DetalleDocenteNormativa[];
  detalle_cursos: DetalleCursoNormativa[];
  detalle_grupos_pie: DetalleGrupoPieNormativa[];
}

