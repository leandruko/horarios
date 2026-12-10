"""
schemas.py
Modelos Pydantic v2 para validación y serialización de datos de la API.
Soporta:
- Desglose Contractual Docente en Tiempo Real.
- Grupos de Trabajo Colaborativo Multi-Docente (Decreto 170).
- Bandas de Electivos Simultáneos (3° y 4° Medio).
- Horarios de Básica, Media y EPJA.
"""

from typing import Optional, List, Literal
from datetime import datetime
from pydantic import BaseModel, Field


# ==========================================
# 1. Esquemas para Profesor y Desglose Contractual
# ==========================================
class ProfesorBase(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=100, example="Prof. Roberto Silva")
    tipo: Literal["Regular", "PIE"] = Field(..., example="Regular")
    horas_contrato: int = Field(..., ge=1, le=60, example=30)

    # Desglose no lectivo institucional (en bloques de 45 min para el solver)
    horas_ley_20903: int = Field(default=4, ge=0, le=25, example=4)
    horas_coordinacion: int = Field(default=2, ge=0, le=15, example=2)
    horas_atencion_apoderados: int = Field(default=1, ge=0, le=15, example=1)
    horas_trabajo_pedagogico: int = Field(default=2, ge=0, le=20, example=2)

    # Desglose de Carga Horaria exacto en MINUTOS (Horas y Minutos reales: ej. 1h 05m = 65m, 2h 35m = 155m, 5h 30m = 330m, 2h 50m = 170m)
    minutos_lectivos_manual: Optional[int] = Field(default=None, ge=0, le=3000)
    minutos_ley_20903: Optional[int] = Field(default=240, ge=0, le=1500)
    minutos_coordinacion: Optional[int] = Field(default=120, ge=0, le=900)
    minutos_reunion_pie: Optional[int] = Field(default=65, ge=0, le=900)
    minutos_trabajo_pedagogico: Optional[int] = Field(default=155, ge=0, le=1800)
    minutos_colaborativo_pie: Optional[int] = Field(default=0, ge=0, le=1500)
    minutos_recreo: Optional[int] = Field(default=170, ge=0, le=900)

    # Jornada y Disponibilidad Horaria
    jornada_laboral: Optional[str] = Field(default="COMPLETA", example="COMPLETA")  # 'COMPLETA', 'MAÑANA', 'TARDE', 'VESPERTINA'
    bloques_no_disponibles: Optional[str] = Field(default=None, example="Viernes|Bloque 8,Miércoles|Bloque 9")
    beneficio_epja_ingreso_tardio: Optional[bool] = Field(
        default=False,
        example=False,
        description="Beneficio para docentes EPJA: evita programar clases a primera hora (08:00 - 09:30) y prioriza electivos/talleres en la tarde",
    )
    asiste_consejo_profesores: Optional[bool] = Field(
        default=True,
        example=True,
        description="Si el docente debe asistir al Consejo de Profesores institucional (Martes 16:30 - 18:30)",
    )


class ProfesorCreate(ProfesorBase):
    pass


class ProfesorResponse(ProfesorBase):
    id: int
    # Cantidad de bloques pedagógicos (1 bloque = 45 minutos)
    horas_pedagogicas_asignadas: Optional[int] = 0
    bloques_colaborativos_asignados: Optional[int] = 0
    total_horas_asignadas: Optional[int] = 0
    diferencia_contrato: Optional[int] = 0

    # Métricas exactas en minutos (combinando bloques de 45m + desglose en horas y minutos)
    minutos_aula_asignados: Optional[int] = 0
    minutos_colaborativo_calculados: Optional[int] = 0
    minutos_totales_asignados: Optional[int] = 0
    minutos_contrato: Optional[int] = 0
    minutos_diferencia: Optional[int] = 0
    bloques_contrato_equivalentes: Optional[int] = 0
    tiempo_aula_formato: Optional[str] = "0h 00m"
    tiempo_total_formato: Optional[str] = "0h 00m"
    tiempo_diferencia_formato: Optional[str] = "0h 00m"

    class Config:
        from_attributes = True


# ==========================================
# 2. Esquemas para Curso
# ==========================================
class CursoBase(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=80, example="3° Medio A")
    nivel: Literal["Parvularia", "Basica", "Media", "EPJA"] = Field(..., example="Media")
    jornada: Optional[Literal["MAÑANA", "TARDE", "COMPLETA", "VESPERTINA"]] = Field(default="COMPLETA", example="COMPLETA")
    sala: Optional[str] = Field(default=None, max_length=100, example="Sala 3° Medio")


class CursoCreate(CursoBase):
    pass


class CursoResponse(CursoBase):
    id: int

    class Config:
        from_attributes = True


# ==========================================
# 3. Esquemas para Materia / Asignatura
# ==========================================
class MateriaBase(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=100, example="Matemáticas")
    area: Optional[str] = Field(default="General", example="Científica")


class MateriaCreate(MateriaBase):
    pass


class MateriaResponse(MateriaBase):
    id: int

    class Config:
        from_attributes = True


# ==========================================
# 4. Esquemas para Carga Académica Regular
# ==========================================
class CargaAcademicaBase(BaseModel):
    curso_id: int
    profesor_regular_id: int
    profesor_pie_id: Optional[int] = None
    asignatura: Optional[str] = Field(default=None, max_length=100)
    materia_id: Optional[int] = None
    sala: Optional[str] = Field(default=None, max_length=100, example="Gimnasio Techado")

    bloques_totales: int = Field(default=4, ge=1, le=20, example=6)
    bloques_co_docencia: int = Field(default=0, ge=0, le=20, example=2)
    bloques_aula_recursos: int = Field(default=0, ge=0, le=20, example=2)
    horas_colaborativo: int = Field(default=0, ge=0, le=10, example=1)
    requiere_pie: bool = Field(default=False)
    bloques_requeridos: Optional[int] = None


class CargaAcademicaCreate(CargaAcademicaBase):
    pass


class CargaAcademicaResponse(CargaAcademicaBase):
    id: int
    profesor_regular: Optional[ProfesorResponse] = None
    profesor_pie: Optional[ProfesorResponse] = None
    curso: Optional[CursoResponse] = None

    class Config:
        from_attributes = True


# ==========================================
# 5. Esquemas para Grupos de Trabajo Colaborativo (Multi-Docente)
# ==========================================
class GrupoColaborativoBase(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=100, example="Colaborativo 3° y 4° Medio")
    bloques_semanales: int = Field(default=2, ge=1, le=6, example=2)
    sala: Optional[str] = Field(default="Sala de Profesores", max_length=100, example="Sala de Profesores")
    profesores_ids: List[int] = Field(..., min_length=2, example=[1, 2, 3])


class GrupoColaborativoCreate(GrupoColaborativoBase):
    pass


class GrupoColaborativoResponse(BaseModel):
    id: int
    nombre: str
    bloques_semanales: int
    sala: Optional[str] = "Sala de Profesores"
    profesores: List[ProfesorResponse] = []

    class Config:
        from_attributes = True


# ==========================================
# 6. Esquemas para Bandas de Electivos (3° y 4° Medio)
# ==========================================
class BandaElectivaItemBase(BaseModel):
    profesor_id: int
    asignatura: str = Field(..., min_length=2, max_length=100, example="Biología Celular")
    sala: Optional[str] = Field(default=None, max_length=100, example="Laboratorio de Ciencias")


class BandaElectivaItemCreate(BandaElectivaItemBase):
    pass


class BandaElectivaItemResponse(BandaElectivaItemBase):
    id: int
    profesor: Optional[ProfesorResponse] = None

    class Config:
        from_attributes = True


class BandaElectivaBase(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=100, example="Banda Electiva 1 (3° y 4° Medio)")
    bloques_semanales: int = Field(default=6, ge=1, le=12, example=6)
    bloques_por_dia: int = Field(default=2, ge=2, le=3, example=2)
    preferencia_horario: Literal["PRIMERA_HORA", "ULTIMA_HORA", "LIBRE"] = "PRIMERA_HORA"
    cursos_ids: List[int] = Field(..., min_length=1, example=[1, 2])


class BandaElectivaCreate(BandaElectivaBase):
    items: List[BandaElectivaItemCreate] = Field(..., min_length=1)


class BandaElectivaResponse(BaseModel):
    id: int
    nombre: str
    bloques_semanales: int
    bloques_por_dia: int = 2
    preferencia_horario: str
    cursos: List[CursoResponse] = []
    items: List[BandaElectivaItemResponse] = []

    class Config:
        from_attributes = True


# ==========================================
# 7. Esquemas para Horario Generado
# ==========================================
TipoActividadHorario = Literal[
    "CLASE_REGULAR",
    "CO_DOCENCIA",
    "AULA_RECURSOS",
    "ELECTIVO",
    "TRABAJO_COLABORATIVO",
    "CONSEJO_PROFESORES",
    "CONSEJO_PARVULARIA",
    "LEY_20903",
    "REUNION_COORDINACION",
    "ATENCION_APODERADOS",
    "TRABAJO_PEDAGOGICO",
    "TURNO_PATIO",
    "REFUERZO_PEDAGOGICO",
    "DISPONIBILIDAD_REEMPLAZO",
]


class ClonarReemplazoRequest(BaseModel):
    nombre_reemplazante: str = Field(..., min_length=2, max_length=120, example="Rodrigo Morales (Reemplazo Andrea C.)")
    horas_contrato: int = Field(default=30, ge=1, le=44, example=30)
    transferir_en_horario: bool = Field(default=False, description="Si es True, reasigna los bloques del titular al reemplazante en el horario")
    copiar_no_lectivos: bool = Field(default=True, description="Copiar horas no lectivas o solo clases presenciales")
    bloques_ids: Optional[List[int]] = Field(default=None, description="Lista opcional de IDs de bloques a transferir/copiar")


class AsignarBloqueManualRequest(BaseModel):
    profesor_id: int
    curso_id: Optional[int] = None
    dia: str
    bloque: str
    tipo_actividad: TipoActividadHorario
    titulo: str
    sala: Optional[str] = "Sala de Profesores"


class MoverBloqueRequest(BaseModel):
    horario_id: int
    nuevo_dia: str
    nuevo_bloque: str
    nueva_sala: Optional[str] = None


class IntercambiarBloquesRequest(BaseModel):
    horario_id_1: int
    horario_id_2: int


class RevertirBloqueRequest(BaseModel):
    horario_id: int


class ReacomodarBloqueRequest(BaseModel):
    horario_id: int


class FijarBloqueRequest(BaseModel):
    bloque_fijo: bool = True


class HorarioDetalladoItem(BaseModel):
    id: int
    dia: str
    bloque: str
    posicion_anterior_dia: Optional[str] = None
    posicion_anterior_bloque: Optional[str] = None
    tipo_actividad: TipoActividadHorario
    titulo: str
    sala: Optional[str] = None
    bloque_fijo: bool = False

    carga_academica_id: Optional[int] = None
    banda_electiva_id: Optional[int] = None
    grupo_colaborativo_id: Optional[int] = None

    asignatura: Optional[str] = None
    curso_id: Optional[int] = None
    curso_nombre: Optional[str] = None
    curso_nivel: Optional[str] = None

    profesor_regular_id: Optional[int] = None
    profesor_regular_nombre: Optional[str] = None
    profesor_pie_id: Optional[int] = None
    profesor_pie_nombre: Optional[str] = None
    requiere_pie: bool = False
    cursos_ids: Optional[List[int]] = None
    profesores_nombres: Optional[List[str]] = None


class GenerarHorarioResponse(BaseModel):
    status: str
    message: str
    total_bloques_programados: int
    total_cargas: int
    horarios: List[HorarioDetalladoItem]


class ResumenEstadisticas(BaseModel):
    total_profesores: int
    profesores_regulares: int
    profesores_pie: int
    total_cursos: int
    cursos_parvularia: int = 0
    cursos_basica: int
    cursos_media: int
    cursos_epja: int
    total_materias: int = 0
    total_cargas: int
    cargas_pie: int
    total_bandas_electivas: int = 0
    total_grupos_colaborativos: int = 0
    total_bloques_demandados: int
    total_bloques_programados: int


# ==========================================
# 8. Esquemas para Perfiles / Versiones de Horario
# ==========================================
EstadoVersionHorario = Literal["BORRADOR", "EN_REVISION", "OFICIAL", "AUTO_RESPALDO", "ARCHIVADA"]


class PerfilHorarioCreate(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=120, example="Horario Oficial Marzo 2026")
    descripcion: Optional[str] = Field(None, max_length=300, example="Versión con 0 ventanas y 25 días libres")
    codigo_version: Optional[str] = Field(None, max_length=24, example="v1.1")
    tipo_salto: Literal["menor", "mayor"] = Field(default="menor")
    estado: EstadoVersionHorario = Field(default="BORRADOR")
    notas_cambio: Optional[str] = Field(None, max_length=1000)


class PerfilHorarioUpdate(BaseModel):
    nombre: Optional[str] = Field(None, min_length=2, max_length=120)
    descripcion: Optional[str] = Field(None, max_length=300)
    estado: Optional[EstadoVersionHorario] = None
    notas_cambio: Optional[str] = Field(None, max_length=1000)
    actualizar_bloques_actuales: bool = False


class PerfilHorarioResponse(BaseModel):
    id: int
    codigo_version: Optional[str] = "v1.0"
    nombre: str
    descripcion: Optional[str] = None
    estado: Optional[str] = "BORRADOR"
    notas_cambio: Optional[str] = None
    es_automatico: bool = False
    origen_version: Optional[str] = None
    fecha_creacion: datetime
    es_activo: bool
    total_bloques: int
    total_ventanas: int
    score_confort: float
    score_normativa: float

    class Config:
        from_attributes = True


class PrecargaBasicaRequest(BaseModel):
    modo: Literal["sumar", "limpiar"] = Field(
        default="sumar",
        description="'sumar' agrega sin borrar ni duplicar; 'limpiar' respalda la BD actual, la vacía y precarga lo elegido.",
    )
    incluir_parvularia: bool = True
    incluir_basica: bool = True
    incluir_media: bool = True
    incluir_epja: bool = False
    incluir_asignaturas: bool = True
    incluir_docentes_base: bool = True
    incluir_salas_compartidas: bool = True


class SalaCompartidaCreate(BaseModel):
    nombre: str = Field(..., min_length=2, max_length=120)
    capacidad_simultanea: int = Field(default=1, ge=1, le=10)
    activa: bool = True


class SalaCompartidaResponse(SalaCompartidaCreate):
    id: int

    class Config:
        from_attributes = True
